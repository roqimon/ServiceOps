for fname in ['run_v1_now.py', 'run_v2_exec.py']:
    with open('scripts/' + fname, 'r', encoding='utf-8') as f:
        lines = f.readlines()
    print(f"\nOccurrences in {fname}:")
    for idx, l in enumerate(lines):
        if 'pin' in l.lower() or '1993' in l.lower():
            print(f"  Line {idx+1}: {l.strip()}")
