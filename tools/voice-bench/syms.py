import struct, sys
def rd(f, fmt): return struct.unpack('<' + fmt, f.read(struct.calcsize('<' + fmt)))
def rstr(f): (n,) = rd(f, 'i'); return f.read(n).decode('utf8', 'replace')
f = open(sys.argv[1], 'rb')
magic, = rd(f, 'i'); ftype = rstr(f); atype = rstr(f); ver, flags = rd(f, 'ii'); props, start, ns, na = rd(f, 'Qqqq')
print(hex(magic), ftype, atype, ver, flags, file=sys.stderr)
words = []
for which in ('i', 'o'):
    if flags & (1 if which == 'i' else 2):
        m, = rd(f, 'i'); name = rstr(f); avail, size = rd(f, 'qq')
        tab = [(rstr(f), rd(f, 'q')[0]) for _ in range(size)]
        print(which, name, size, file=sys.stderr)
        if which == 'o' or not words: words = [w for w, k in tab]
open(sys.argv[2], 'w').write('\n'.join(w for w in words if w and not w.startswith('<') and not w.startswith('#') and w not in ('!SIL', '[unk]')))
