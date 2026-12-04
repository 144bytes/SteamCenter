//! Whole numbers in a running program's memory: find a 4-byte value, narrow the finds down after it changes in the
//! program, write a new one. Nothing is installed or injected: only the functions any debugger uses
//! (ReadProcessMemory, WriteProcessMemory).

use std::ffi::c_void;

use serde::Serialize;
use windows::Win32::Foundation::{CloseHandle, ERROR_ACCESS_DENIED, HANDLE};
use windows::Win32::System::Diagnostics::Debug::{ReadProcessMemory, WriteProcessMemory};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Memory::{
    VirtualQueryEx, MEMORY_BASIC_INFORMATION, MEM_COMMIT, PAGE_EXECUTE_READWRITE, PAGE_EXECUTE_WRITECOPY, PAGE_GUARD,
    PAGE_READWRITE, PAGE_WRITECOPY,
};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_ACCESS_RIGHTS, PROCESS_QUERY_INFORMATION, PROCESS_VM_OPERATION, PROCESS_VM_READ, PROCESS_VM_WRITE,
};

use super::win32::from_wide;

/// The size of the value searched for: a 4-byte whole number (money, ammo, resources).
const SIZE: usize = 4;
/// How much of a region is read at once.
const CHUNK: usize = 1 << 20;
const PAGE: usize = 4096;

#[derive(Debug)]
pub enum MemError {
    /// Windows refused to open the program: it runs as administrator, or is protected.
    Denied,
    /// The program has exited.
    Gone,
    Write(String),
}

#[derive(Serialize)]
pub struct Process {
    pub pid: u32,
    pub name: String,
}

/// The running programs, by name.
pub fn processes() -> Vec<Process> {
    let me = std::process::id();
    let mut list = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return list };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            // 0 and 4 are Windows itself.
            if e.th32ProcessID > 4 && e.th32ProcessID != me {
                list.push(Process { pid: e.th32ProcessID, name: from_wide(&e.szExeFile) });
            }
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    list.sort_by_cached_key(|p| (p.name.to_lowercase(), p.pid));
    list
}

/// An open program, closed when dropped.
struct Handle(HANDLE);

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn open(pid: u32, access: PROCESS_ACCESS_RIGHTS) -> Result<Handle, MemError> {
    unsafe { OpenProcess(access | PROCESS_QUERY_INFORMATION, false, pid) }.map(Handle).map_err(|e| {
        if e.code() == ERROR_ACCESS_DENIED.to_hresult() {
            MemError::Denied
        } else {
            MemError::Gone
        }
    })
}

/// The committed writable regions (start, size): where a program keeps the numbers that change.
fn regions(h: &Handle) -> Vec<(usize, usize)> {
    let writable = PAGE_READWRITE | PAGE_WRITECOPY | PAGE_EXECUTE_READWRITE | PAGE_EXECUTE_WRITECOPY;
    let mut out = Vec::new();
    let mut at = 0usize;
    loop {
        let mut m = MEMORY_BASIC_INFORMATION::default();
        let n = unsafe { VirtualQueryEx(h.0, Some(at as *const c_void), &mut m, std::mem::size_of::<MEMORY_BASIC_INFORMATION>()) };
        if n == 0 || m.RegionSize == 0 {
            break;
        }
        let base = m.BaseAddress as usize;
        if m.State == MEM_COMMIT && (m.Protect & writable).0 != 0 && (m.Protect & PAGE_GUARD).0 == 0 {
            out.push((base, m.RegionSize));
        }
        let Some(next) = base.checked_add(m.RegionSize) else { break };
        at = next;
    }
    out
}

/// Read `buf.len()` bytes at `address`; false - not readable (freed or changed meanwhile).
fn read(h: &Handle, address: usize, buf: &mut [u8]) -> bool {
    unsafe { ReadProcessMemory(h.0, address as *const c_void, buf.as_mut_ptr().cast(), buf.len(), None) }.is_ok()
}

/// Every aligned place holding `value`. `limit` - more finds than this stop the search (a value too common to
/// narrow down): None.
pub fn first_scan(pid: u32, value: i32, limit: usize) -> Result<Option<Vec<usize>>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    let want = value.to_le_bytes();
    let mut found = Vec::new();
    let mut buf = vec![0u8; CHUNK];
    for (start, size) in regions(&h) {
        let mut off = 0;
        while off < size {
            let len = CHUNK.min(size - off);
            if read(&h, start + off, &mut buf[..len]) {
                for (i, w) in buf[..len].as_chunks::<SIZE>().0.iter().enumerate() {
                    if *w == want {
                        found.push(start + off + i * SIZE);
                    }
                }
                if found.len() > limit {
                    return Ok(None);
                }
            }
            off += len;
        }
    }
    Ok(Some(found))
}

/// The finds (in address order) that now hold `value`; a page that can no longer be read drops its finds.
pub fn next_scan(pid: u32, finds: &[usize], value: i32) -> Result<Vec<usize>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    let want = value.to_le_bytes();
    let mut kept = Vec::new();
    let mut page = [0u8; PAGE];
    let mut i = 0;
    while i < finds.len() {
        let base = finds[i] & !(PAGE - 1);
        let ok = read(&h, base, &mut page);
        while i < finds.len() && finds[i] & !(PAGE - 1) == base {
            // The finds are aligned: a value never crosses its page.
            let o = finds[i] - base;
            if ok && page[o..o + SIZE] == want {
                kept.push(finds[i]);
            }
            i += 1;
        }
    }
    Ok(kept)
}

/// The value now at each address; None - no longer readable.
pub fn values(pid: u32, addresses: &[usize]) -> Result<Vec<Option<i32>>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    Ok(addresses
        .iter()
        .map(|&a| {
            let mut b = [0u8; SIZE];
            read(&h, a, &mut b).then(|| i32::from_le_bytes(b))
        })
        .collect())
}

pub fn write(pid: u32, address: usize, value: i32) -> Result<(), MemError> {
    let h = open(pid, PROCESS_VM_WRITE | PROCESS_VM_OPERATION)?;
    let b = value.to_le_bytes();
    unsafe { WriteProcessMemory(h.0, address as *const c_void, b.as_ptr().cast(), SIZE, None) }
        .map_err(|e| MemError::Write(e.message()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Our own memory: a value is found, narrowed down after it changes, and written.
    #[test]
    fn finds_narrows_and_writes_a_number() {
        let pid = std::process::id();
        let cell = Box::new(std::sync::atomic::AtomicI32::new(73_519_284));
        let at = cell.as_ref() as *const _ as usize;
        let first = first_scan(pid, 73_519_284, 1_000_000).unwrap().unwrap();
        assert!(first.contains(&at));
        cell.store(73_519_285, std::sync::atomic::Ordering::SeqCst);
        let next = next_scan(pid, &first, 73_519_285).unwrap();
        assert!(next.contains(&at));
        write(pid, at, 42).unwrap();
        assert_eq!(cell.load(std::sync::atomic::Ordering::SeqCst), 42);
        assert_eq!(values(pid, &[at]).unwrap(), vec![Some(42)]);
    }
}
