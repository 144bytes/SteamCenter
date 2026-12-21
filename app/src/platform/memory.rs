//! Numbers in a running program's memory: find a value (whole numbers of 2, 4 or 8 bytes, float, double), narrow the
//! finds down after it changes in the program, write a new one. Nothing is installed or injected: only the functions
//! any debugger uses (ReadProcessMemory, WriteProcessMemory).

use std::collections::HashSet;
use std::ffi::c_void;

use serde::{Deserialize, Serialize};
use windows::Win32::Foundation::{CloseHandle, BOOL, ERROR_ACCESS_DENIED, HANDLE, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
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

use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, GWL_EXSTYLE,
    GW_OWNER, WS_EX_TOOLWINDOW,
};

use super::win32::from_wide;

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

/// The running programs with a window of their own on the screen, by name: a game always has one, while the
/// background processes of Windows and of other programs (services, helpers, updaters) have none.
pub fn processes() -> Vec<Process> {
    let me = std::process::id();
    let windowed = windowed_pids();
    let mut list = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return list };
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        while ok {
            // 0 and 4 are Windows itself.
            if e.th32ProcessID > 4 && e.th32ProcessID != me && windowed.contains(&e.th32ProcessID) {
                list.push(Process { pid: e.th32ProcessID, name: from_wide(&e.szExeFile) });
            }
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    list.sort_by_cached_key(|p| (p.name.to_lowercase(), p.pid));
    list
}

/// The processes owning a window a person sees on the screen or the taskbar: visible, with a title, not a tool
/// window, not owned by another window, not hidden by Windows (the "cloaked" windows of suspended Store apps).
fn windowed_pids() -> HashSet<u32> {
    unsafe extern "system" fn each(hwnd: HWND, found: LPARAM) -> BOOL {
        let found = &mut *(found.0 as *mut HashSet<u32>);
        let tool = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0;
        let owned = GetWindow(hwnd, GW_OWNER).is_ok_and(|o| !o.is_invalid());
        let mut cloaked = 0u32;
        let hidden = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, (&mut cloaked as *mut u32).cast(), 4).is_ok() && cloaked != 0;
        if IsWindowVisible(hwnd).as_bool() && GetWindowTextLengthW(hwnd) > 0 && !tool && !owned && !hidden {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            found.insert(pid);
        }
        true.into()
    }
    let mut found = HashSet::new();
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&mut found as *mut HashSet<u32> as isize));
    }
    found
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

/// How a number is kept in memory. Money, ammo and resources are mostly 4-byte whole numbers; GameMaker and browser
/// games keep every number as a double, Unity games often a float.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    I16,
    I32,
    I64,
    F32,
    F64,
}

impl Kind {
    /// What a search "of all types" looks for: 2-byte numbers only when chosen, they match almost any value.
    pub const ALL: [Kind; 4] = [Kind::I32, Kind::I64, Kind::F32, Kind::F64];

    fn size(self) -> usize {
        match self {
            Kind::I16 => 2,
            Kind::I32 | Kind::F32 => 4,
            Kind::I64 | Kind::F64 => 8,
        }
    }

    /// The places searched are this far apart. 8-byte values too: a 32-bit program keeps them 4-aligned.
    fn step(self) -> usize {
        if self == Kind::I16 { 2 } else { 4 }
    }

    /// How a place of this kind holds `n`; None - this kind can't hold it (a fraction in a whole number).
    fn test(self, n: &Number) -> Option<Test> {
        let whole = |b: &[u8]| {
            let mut a = [0u8; 8];
            a[..b.len()].copy_from_slice(b);
            Test::Bytes(a)
        };
        // A fraction typed with the same digits as the game shows: 150 finds 149.5..150.5, 1.25 finds 1.245..1.255.
        let half = 0.5 * 10f64.powi(-n.decimals);
        match self {
            Kind::I16 => n.whole.and_then(|w| i16::try_from(w).ok()).map(|v| whole(&v.to_le_bytes())),
            Kind::I32 => n.whole.and_then(|w| i32::try_from(w).ok()).map(|v| whole(&v.to_le_bytes())),
            Kind::I64 => n.whole.map(|v| whole(&v.to_le_bytes())),
            Kind::F32 => Some(Test::F32((n.value - half) as f32, (n.value + half) as f32)),
            Kind::F64 => Some(Test::F64(n.value - half, n.value + half)),
        }
    }

    /// `n` as this kind keeps it; None - it can't.
    fn encode(self, n: &Number) -> Option<Vec<u8>> {
        match self {
            Kind::I16 => n.whole.and_then(|w| i16::try_from(w).ok()).map(|v| v.to_le_bytes().to_vec()),
            Kind::I32 => n.whole.and_then(|w| i32::try_from(w).ok()).map(|v| v.to_le_bytes().to_vec()),
            Kind::I64 => n.whole.map(|v| v.to_le_bytes().to_vec()),
            Kind::F32 => Some(n.value as f32).filter(|v| v.is_finite()).map(|v| v.to_le_bytes().to_vec()),
            Kind::F64 => Some(n.value.to_le_bytes().to_vec()),
        }
    }

    pub fn holds(self, n: &Number) -> bool {
        self.encode(n).is_some()
    }

    /// The number in `b` (`size()` bytes), as the page shows it.
    fn show(self, b: &[u8]) -> String {
        match self {
            Kind::I16 => i16::from_le_bytes([b[0], b[1]]).to_string(),
            Kind::I32 => i32::from_le_bytes(b[..4].try_into().unwrap()).to_string(),
            Kind::I64 => i64::from_le_bytes(b[..8].try_into().unwrap()).to_string(),
            Kind::F32 => f32::from_le_bytes(b[..4].try_into().unwrap()).to_string(),
            Kind::F64 => f64::from_le_bytes(b[..8].try_into().unwrap()).to_string(),
        }
    }
}

/// A number as typed: "1 500", "-20", "2,5" and "2.5" alike.
#[derive(Debug, Clone, Copy)]
pub struct Number {
    value: f64,
    /// The number when it is whole (typed without a fraction).
    whole: Option<i64>,
    /// Digits after the point.
    decimals: i32,
}

impl Number {
    pub fn parse(text: &str) -> Option<Self> {
        let s: String = text.chars().filter(|c| !c.is_whitespace()).map(|c| if c == ',' { '.' } else { c }).collect();
        if s.is_empty() || !s.chars().all(|c| c.is_ascii_digit() || c == '.' || c == '-') {
            return None;
        }
        let value = s.parse::<f64>().ok().filter(|v| v.is_finite())?;
        let decimals = s.split_once('.').map_or(0, |(_, f)| f.len() as i32);
        Some(Self { value, whole: if s.contains('.') { None } else { s.parse().ok() }, decimals })
    }
}

/// What a place must hold to match.
#[derive(Debug, Clone, Copy)]
enum Test {
    /// A whole number: these bytes (the kind's size of them).
    Bytes([u8; 8]),
    /// A fraction from..below.
    F32(f32, f32),
    F64(f64, f64),
}

impl Test {
    /// `b` holds at least the kind's size of bytes.
    fn matches(&self, kind: Kind, b: &[u8]) -> bool {
        match *self {
            Test::Bytes(want) => b[..kind.size()] == want[..kind.size()],
            Test::F32(lo, hi) => {
                let v = f32::from_le_bytes(b[..4].try_into().unwrap());
                v >= lo && v < hi
            }
            Test::F64(lo, hi) => {
                let v = f64::from_le_bytes(b[..8].try_into().unwrap());
                v >= lo && v < hi
            }
        }
    }
}

/// A place holding the searched number, and how it holds it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Find {
    pub address: usize,
    pub kind: Kind,
}

/// Every aligned place holding `n` as one of `kinds`, in address order. `limit` - more finds than this stop the
/// search (a value too common to narrow down): None.
pub fn first_scan(pid: u32, kinds: &[Kind], n: &Number, limit: usize) -> Result<Option<Vec<Find>>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    let tests: Vec<(Kind, Test)> = kinds.iter().filter_map(|&k| Some((k, k.test(n)?))).collect();
    let Some(step) = tests.iter().map(|(k, _)| k.step()).min() else { return Ok(Some(Vec::new())) };
    // A chunk is read with the start of the next one: a value at its end is whole.
    const TAIL: usize = 8;
    let mut found = Vec::new();
    let mut buf = vec![0u8; CHUNK + TAIL];
    for (start, size) in regions(&h) {
        let mut off = 0;
        while off < size {
            let len = CHUNK.min(size - off);
            let have = len + TAIL.min(size - off - len);
            if read(&h, start + off, &mut buf[..have]) {
                for p in (0..len).step_by(step) {
                    for &(kind, test) in &tests {
                        if p % kind.step() == 0 && p + kind.size() <= have && test.matches(kind, &buf[p..]) {
                            found.push(Find { address: start + off + p, kind });
                        }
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

/// The finds (in address order) that now hold `n`; a page that can no longer be read drops its finds, and so does a
/// kind that can't hold `n`.
pub fn next_scan(pid: u32, finds: &[Find], n: &Number) -> Result<Vec<Find>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    let tests: Vec<(Kind, Option<Test>)> = [Kind::I16, Kind::I32, Kind::I64, Kind::F32, Kind::F64].map(|k| (k, k.test(n))).into();
    let test = |k: Kind| tests.iter().find(|(t, _)| *t == k).and_then(|(_, t)| *t);
    let mut kept = Vec::new();
    // A page with the start of the next one: an 8-byte value may cross into it.
    let mut page = [0u8; PAGE + 8];
    let mut i = 0;
    while i < finds.len() {
        let base = finds[i].address & !(PAGE - 1);
        let have = if read(&h, base, &mut page) { PAGE + 8 } else if read(&h, base, &mut page[..PAGE]) { PAGE } else { 0 };
        while i < finds.len() && finds[i].address & !(PAGE - 1) == base {
            let f = finds[i];
            let o = f.address - base;
            if o + f.kind.size() <= have && test(f.kind).is_some_and(|t| t.matches(f.kind, &page[o..])) {
                kept.push(f);
            }
            i += 1;
        }
    }
    Ok(kept)
}

/// The number now at each find, as the page shows it; None - no longer readable.
pub fn values(pid: u32, finds: &[Find]) -> Result<Vec<Option<String>>, MemError> {
    let h = open(pid, PROCESS_VM_READ)?;
    Ok(finds
        .iter()
        .map(|f| {
            let mut b = [0u8; 8];
            read(&h, f.address, &mut b[..f.kind.size()]).then(|| f.kind.show(&b))
        })
        .collect())
}

/// Write `n` at the find, as its kind keeps it. Err(None) - the kind can't hold `n`.
pub fn write(pid: u32, at: Find, n: &Number) -> Result<(), Option<MemError>> {
    let b = at.kind.encode(n).ok_or(None)?;
    let h = open(pid, PROCESS_VM_WRITE | PROCESS_VM_OPERATION)?;
    unsafe { WriteProcessMemory(h.0, at.address as *const c_void, b.as_ptr().cast(), b.len(), None) }
        .map_err(|e| Some(MemError::Write(e.message())))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn num(s: &str) -> Number {
        Number::parse(s).unwrap()
    }

    /// Our own memory: a value is found, narrowed down after it changes, and written.
    #[test]
    fn finds_narrows_and_writes_a_number() {
        let pid = std::process::id();
        let cell = Box::new(std::sync::atomic::AtomicI32::new(73_519_284));
        let at = cell.as_ref() as *const _ as usize;
        let first = first_scan(pid, &[Kind::I32], &num("73 519 284"), 1_000_000).unwrap().unwrap();
        let mine = Find { address: at, kind: Kind::I32 };
        assert!(first.contains(&mine));
        cell.store(73_519_285, std::sync::atomic::Ordering::SeqCst);
        let next = next_scan(pid, &first, &num("73519285")).unwrap();
        assert!(next.contains(&mine));
        write(pid, mine, &num("42")).unwrap();
        assert_eq!(cell.load(std::sync::atomic::Ordering::SeqCst), 42);
        assert_eq!(values(pid, &[mine]).unwrap(), vec![Some("42".to_string())]);
    }

    /// A search of all types finds a double and a float as the game shows them (rounded), and an 8-byte number.
    #[test]
    fn finds_every_kind() {
        let pid = std::process::id();
        let cells = Box::new((48_211.25f64, 48_211.75f32, 9_000_048_211i64));
        let (d, f, l) = (&cells.0 as *const _ as usize, &cells.1 as *const _ as usize, &cells.2 as *const _ as usize);
        let found = first_scan(pid, &Kind::ALL, &num("48211"), 1_000_000).unwrap().unwrap();
        assert!(found.contains(&Find { address: d, kind: Kind::F64 }));
        assert!(!found.iter().any(|x| x.address == f), "48211.75 shows as 48212");
        let found = first_scan(pid, &Kind::ALL, &num("48211,8"), 1_000_000).unwrap().unwrap();
        assert!(found.contains(&Find { address: f, kind: Kind::F32 }));
        let found = first_scan(pid, &Kind::ALL, &num("9000048211"), 1_000_000).unwrap().unwrap();
        assert!(found.contains(&Find { address: l, kind: Kind::I64 }));
        let at = Find { address: d, kind: Kind::F64 };
        write(pid, at, &num("0.5")).unwrap();
        assert_eq!(values(pid, &[at]).unwrap(), vec![Some("0.5".to_string())]);
        assert!(write(pid, Find { address: l, kind: Kind::I64 }, &num("1.5")).unwrap_err().is_none());
        std::hint::black_box(&cells);
    }

    #[test]
    fn numbers_are_read_as_typed() {
        let n = num(" 1 500 ");
        assert_eq!((n.whole, n.decimals), (Some(1500), 0));
        let n = num("-2,50");
        assert_eq!((n.value, n.whole, n.decimals), (-2.5, None, 2));
        assert!(Number::parse("12a").is_none() && Number::parse("").is_none() && Number::parse("1e9").is_none());
        assert!(!Kind::I32.holds(&num("1.5")) && Kind::F32.holds(&num("1.5")));
        assert!(!Kind::I16.holds(&num("40000")) && Kind::I32.holds(&num("40000")));
        let big = num(&format!("4{}", "0".repeat(38)));
        assert!(!Kind::F32.holds(&big) && Kind::F64.holds(&big));
    }
}
