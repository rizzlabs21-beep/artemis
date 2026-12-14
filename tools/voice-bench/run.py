import json, sys, subprocess, itertools
import os
phrase = sys.argv[1]; grammar = sys.argv[2] if len(sys.argv) > 2 else 'grammar'
HI = os.environ.get('LANGK') == 'hi'
VOICES = ['hi', 'hi+f2', 'hi+m3', 'hi+f4'] if HI else ['en-us', 'en-gb', 'en-029', 'hi', 'en-us+f3', 'hi+f2']
COND = [(None, 1), (15, 1), (8, 1), (None, 0.08), (5, 0.3)]
NEG = ['what are we doing for lunch today', 'is the bus coming now', 'please call me when you reach home', 'i will be ready in ten minutes', 'the parcel came yesterday', 'where is the blue car parked', 'can you send me the money', 'my phone battery is low', 'did you finish your work', 'let us meet at the metro station', 'the tea is ready', 'i am going to the market', 'is the auto here yet', 'tell mom i will be late', 'that movie was really good', 'blue is my favourite colour', 'are you ready to go', 'the delivery boy is outside', 'we need to buy some water', 'i lost my umbrella in the train']
cases = []
for v, sp, (snr, g) in itertools.product(VOICES, [150, 190], COND): cases.append({'text': phrase, 'voice': v, 'speed': sp, 'pitch': 50, 'snr': snr, 'gain': g, 'pos': True})
NEGHI = ['आज खाने में क्या है', 'बस कब आएगी', 'घर पहुँच कर फोन करना', 'मैं दस मिनट में तैयार हो जाऊँगी', 'पार्सल कल आ गया था', 'नीली गाड़ी कहाँ खड़ी है', 'मुझे पैसे भेज दो', 'मेरे फोन की बैटरी कम है', 'क्या तुमने काम खत्म किया', 'मेट्रो स्टेशन पर मिलते हैं', 'चाय तैयार है', 'मैं बाज़ार जा रही हूँ', 'ऑटो आया क्या', 'माँ को बोलो मैं लेट हो जाऊँगी', 'वो फिल्म बहुत अच्छी थी', 'आसमान बहुत साफ है', 'चलो अब चलते हैं', 'बाहर कोई खड़ा है', 'हमें पानी खरीदना है', 'ट्रेन में मेरा छाता खो गया']
if HI: NEG = NEGHI
for t, v in itertools.product(NEG, ['hi', 'hi+f2'] if HI else ['en-us', 'hi']): cases.append({'text': t, 'voice': v, 'speed': 170, 'pitch': 50, 'snr': 15, 'gain': 1, 'pos': False})
cfg = {'cases': cases, 'phrases': [phrase] if grammar == 'grammar' else None}
json.dump(cfg, open('/tmp/vt/cfg.json', 'w'))
subprocess.run(['python3', '/tmp/vt/vt.py', '/tmp/vt/cfg.json', '/tmp/vt/out.json'], check=True)
