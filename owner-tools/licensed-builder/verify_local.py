"""Local checks; no production key, remote licensing request or Windows EXE claim."""
import os, sys, tempfile, subprocess, json, importlib.util, hashlib
from pathlib import Path
from license_builder import Brand, ROOT, collect_source, write_launcher, spec_text, version_resource, integrity, DLL_HASH, GATE_HASH

assert hashlib.sha256(integrity().read_bytes()).hexdigest()==DLL_HASH
assert hashlib.sha256((ROOT/'licensing/original_license_gate.py').read_bytes()).hexdigest()==GATE_HASH
# Use a synthetic key and response fixtures, never a customer's real key.
spec=importlib.util.spec_from_file_location('gate',ROOT/'licensing/afx_license_gate.py');gate=importlib.util.module_from_spec(spec);spec.loader.exec_module(gate)
key='af-'+'A'*64;canon='AF-'+'a'*64
assert gate.normalize_key(key)==canon
calls=[]
gate._dll_call=lambda action,k,p:(calls.append((action,k,p)) or '{"valid":true}')
assert gate.verify(key,'example-tool')['valid'] is True and calls[-1]==('verify',canon,'example-tool')
assert gate.verify('invalid','example-tool')['valid'] is False
assert gate.verify(key,'example-tool',True)['valid'] is True and calls[-1][0]=='consume'
gate._dll_call=lambda *args: (_ for _ in ()).throw(RuntimeError('offline'))
assert gate.verify(key,'example-tool')['valid'] is False
print('PASS: original DLL and gate SHA, key normalization, verify/consume contract and fail-closed response (DLL response fixture).')
with tempfile.TemporaryDirectory() as td:
    d=Path(td);p=d/'product';p.mkdir();stage=d/'stage';stage.mkdir()
    # Actual target file writes a marker only if the generated launcher reaches it.
    (p/'main.py').write_text('from pathlib import Path\nPath("executed.txt").write_text("real target ran")\n')
    (p/'assets').mkdir();(p/'assets/data.json').write_text('{"data":1}');(p/'.env').write_text('secret-not-for-build')
    brand=Brand('example-tool','Example Tool',version='1.2.3',filename='Example Tool');brand.validate()
    module,reqs,datas=collect_source(p,p/'main.py',stage,brand,lambda _:None)
    assert module=='main' and 'pyinstaller' in reqs and len(datas)==1 and not (stage/'.env').exists()
    write_launcher(stage,module,brand)
    (stage/'afx_license_gate.py').write_text('def require_license(*args, **kwargs): return False\n')
    denied=subprocess.run([sys.executable,'afx_launcher.py'],cwd=stage);assert denied.returncode!=0 and not(stage/'executed.txt').exists()
    (stage/'afx_license_gate.py').write_text('def require_license(*args, **kwargs): return True\n')
    # Ignore cached fixture bytecode on the second real run.
    import shutil
    shutil.rmtree(stage/'__pycache__',ignore_errors=True)
    allowed=subprocess.run([sys.executable,'-B','afx_launcher.py'],cwd=stage);assert allowed.returncode==0 and (stage/'executed.txt').read_text()=='real target ran'
    code=spec_text(stage,module,brand,datas);compile(code,'fixture.spec','exec');compile(version_resource(brand),'version.txt','exec')
    assert 'afx_license_gate' in code and 'AethexFlow.License.dll' in code and 'Example Tool' in code
    assert brand.values()['ProductVersion']=='1.2.3.0' and brand.values()['ProductName']=='Example Tool'
    # Verify a known licensed source is not silently re-assigned.
    (p/'license_gate.py').write_bytes((ROOT/'licensing/original_license_gate.py').read_bytes());(p/'main.py').write_text('PRODUCT_ID="existing-product"\nfrom license_gate import require_license\n')
    other=d/'mismatch';other.mkdir()
    try:collect_source(p,p/'main.py',other,brand,lambda _:None)
    except RuntimeError as e:assert 'product ID' in str(e)
    else:raise AssertionError('Accepted mismatched product ID')
    print('PASS: real target execution blocked/allowed by generated startup launcher (license fixture), source secret exclusion, resource/spec and branding construction, pre-existing product-ID mismatch rejection.')
print('Windows binary compilation, PE resource inspection and live license activation are owner-machine acceptance steps.')
