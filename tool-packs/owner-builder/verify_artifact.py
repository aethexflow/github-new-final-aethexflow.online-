"""Run in the real build venv after PyInstaller; no fake output acceptance."""
import ctypes, hashlib, json, struct, sys
from ctypes import wintypes
from pathlib import Path
from PyInstaller.archive.readers import CArchiveReader

exe=Path(sys.argv[1]);brand=json.loads(Path(sys.argv[2]).read_text(encoding='utf-8'));icon=Path(sys.argv[3]).read_bytes()
assert exe.is_file()
archive=CArchiveReader(str(exe))
def find(name):
    found=[x for x in archive.toc if x.replace('\\','/').rsplit('/',1)[-1]==name]
    if len(found)!=1:raise RuntimeError('Missing or ambiguous bundle member: '+name)
    return found[0]
embedded=archive.extract(find('AethexFlow.License.dll'))
if hashlib.sha256(embedded).hexdigest()!=brand['dll_sha256']:raise RuntimeError('Packaged DLL failed SHA-256 verification')
embedded_brand=json.loads(archive.extract(find('afx_build_brand.json')))
if embedded_brand!=brand:raise RuntimeError('Packaged product identity differs from configured identity')
if hashlib.sha256(archive.extract(find('AethexFlow.ico'))).digest()!=hashlib.sha256(icon).digest():raise RuntimeError('Packaged activation icon differs from selected icon')
if not any(x.replace('\\','/').rsplit('/',1)[-1] in ('afx_launcher','afx_launcher.py') for x in archive.toc):raise RuntimeError('License-first executable launcher not present')
pyz=next((x for x in archive.toc if x.lower().endswith('.pyz')),None)
if not pyz:raise RuntimeError('Missing compiled Python archive')
modules=archive.open_embedded_archive(pyz).toc
for module in ('afx_license_gate',brand['entry_module']):
    if module not in modules:raise RuntimeError('Missing compiled module: '+module)
print('PASS: actual EXE archive includes exact license DLL, gate, signed-off product metadata, icon and target module.')

# Verify the actual Windows PE version resources, rather than claiming success from arguments alone.
version=ctypes.WinDLL('version',use_last_error=True)
version.GetFileVersionInfoSizeW.argtypes=[wintypes.LPCWSTR,ctypes.POINTER(wintypes.DWORD)];version.GetFileVersionInfoSizeW.restype=wintypes.DWORD
version.GetFileVersionInfoW.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,ctypes.c_void_p];version.GetFileVersionInfoW.restype=wintypes.BOOL
version.VerQueryValueW.argtypes=[ctypes.c_void_p,wintypes.LPCWSTR,ctypes.POINTER(ctypes.c_void_p),ctypes.POINTER(wintypes.UINT)];version.VerQueryValueW.restype=wintypes.BOOL
zero=wintypes.DWORD();n=version.GetFileVersionInfoSizeW(str(exe),ctypes.byref(zero))
if not n:raise RuntimeError('EXE version metadata missing')
buf=ctypes.create_string_buffer(n)
if not version.GetFileVersionInfoW(str(exe),0,n,buf):raise ctypes.WinError(ctypes.get_last_error())
for key,expected in brand['branding'].items():
    ptr=ctypes.c_void_p();length=wintypes.UINT();path='\\StringFileInfo\\040904B0\\'+key
    if not version.VerQueryValueW(buf,path,ctypes.byref(ptr),ctypes.byref(length)):raise RuntimeError('Missing branded version resource '+key)
    value=ctypes.wstring_at(ptr.value)
    if value!=expected:raise RuntimeError('Brand mismatch in '+key+': '+repr(value))
print('PASS: actual Windows PE product, company, version, description and original filename resources.')

# Load as a data file only, not executable code. Compare the actual RT_ICON payload bytes to the ICO entries.
k=ctypes.WinDLL('kernel32',use_last_error=True);P=ctypes.c_void_p
k.LoadLibraryExW.argtypes=[wintypes.LPCWSTR,P,wintypes.DWORD];k.LoadLibraryExW.restype=P
k.FreeLibrary.argtypes=[P];k.FreeLibrary.restype=wintypes.BOOL
k.FindResourceW.argtypes=[P,P,P];k.FindResourceW.restype=P
k.SizeofResource.argtypes=[P,P];k.SizeofResource.restype=wintypes.DWORD
k.LoadResource.argtypes=[P,P];k.LoadResource.restype=P
k.LockResource.argtypes=[P];k.LockResource.restype=P
CB=ctypes.WINFUNCTYPE(wintypes.BOOL,P,P,P,ctypes.c_ssize_t)
k.EnumResourceNamesW.argtypes=[P,P,CB,ctypes.c_ssize_t];k.EnumResourceNamesW.restype=wintypes.BOOL
module=k.LoadLibraryExW(str(exe),None,0x2|0x20)
if not module:raise ctypes.WinError(ctypes.get_last_error())
try:
    seen=set();errs=[]
    @CB
    def callback(h,typ,name,param):
        try:
            res=k.FindResourceW(h,name,typ);size=k.SizeofResource(h,res);ptr=k.LockResource(k.LoadResource(h,res))
            if not ptr or not size:raise RuntimeError('Empty icon resource')
            seen.add(hashlib.sha256(ctypes.string_at(ptr,size)).digest());return True
        except Exception as e:errs.append(str(e));return False
    if not k.EnumResourceNamesW(module,P(3),callback,0) or errs:raise RuntimeError('Unable to inspect EXE icons: '+str(errs))
    reserved,kind,count=struct.unpack_from('<HHH',icon)
    if reserved or kind!=1 or not count:raise RuntimeError('Invalid original ICO directory')
    expected=set()
    for i in range(count):
        size,offset=struct.unpack_from('<II',icon,6+i*16+8)
        if offset+size>len(icon) or not size:raise RuntimeError('Truncated ICO resource')
        expected.add(hashlib.sha256(icon[offset:offset+size]).digest())
    if not expected.issubset(seen):raise RuntimeError('Actual PE icon payload differs from selected branding')
finally:k.FreeLibrary(module)
print('PASS: Windows PE icon resources match selected ICO. Actual application activation still requires a valid test license.')
