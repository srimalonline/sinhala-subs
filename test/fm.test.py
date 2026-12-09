"""Round-trip test: our Unicode->FM output, read back by Pandukabhaya's own
FM->Unicode converter, must give the original text. Needs the pandukabhaya
repo path as argv[1] (it is not shipped)."""
import json, subprocess, sys, os, re
pk = sys.argv[1]; here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, pk)
from pandukabhaya.converter import Converter
conv = Converter("fm_abhaya")
cases = json.load(open(os.path.join(pk, "tests", "test_cases.json"), encoding="utf-8"))[0]["test_cases"]
extra = ["සිංහල උපසිරැසි විනාඩි කිහිපයකින්", "ශ්‍රී ලංකාව", "ක්‍ෂේත්‍රය", "කෞතුකාගාරය", "ගෛරවය", "ඥානය", "ඍතුව", "ඈත", "ඖෂධ", "පුද්ගලයා", "අද්‍යතන", "ස්වර්ණ", "කෘෂිකර්මය", "සෘජු", "දෘෂ්ටිය", "හැමෝටම ආයුබෝවන්! අද අපි කතා කරමු 2026 ගැන."]
uni = [u for _, u in cases] + extra
node = subprocess.run(["node", "-e", "const f=require(process.argv[1]);let s='';process.stdin.on('data',d=>s+=d).on('end',()=>process.stdout.write(JSON.stringify(JSON.parse(s).map(f.toFM))))", os.path.join(here, "..", "js", "fm.js")], input=json.dumps(uni), capture_output=True, text=True, check=True)
fms = json.loads(node.stdout)
bad = 0; exact = 0
for i, (u, f) in enumerate(zip(uni, fms)):
    back = conv.convert(f)
    # a joiner that does not follow a hal mark is invalid Sinhala and is dropped on purpose
    clean = lambda t: re.sub("(?<!\u0dca)\u200d", "", t).strip()
    if clean(back) != clean(u):
        bad += 1
        print("FAIL", i, "\n  in :", u, "\n  fm :", f, "\n  out:", back)
    if i < len(cases) and f == cases[i][0]:
        exact += 1
print(f"{len(uni)-bad}/{len(uni)} round-trip OK; {exact}/{len(cases)} identical to the reference FM text")
sys.exit(1 if bad else 0)
