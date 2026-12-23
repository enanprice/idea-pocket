"""Free scans (Poly Haven, all CC0, commercial use allowed) and fonts (SIL Open Font License) -> assets/, fonts/"""
import json, os, subprocess, concurrent.futures as F
os.chdir(os.path.dirname(os.path.abspath(__file__)))
get = lambda u, o: os.path.exists(o) or (os.makedirs(os.path.dirname(o), exist_ok=True), subprocess.run(['curl', '-fsSL', '-A', 'Mozilla/5.0', u, '-o', o], check=True))
api = lambda a: json.loads(subprocess.check_output(['curl', '-fsSL', '-A', 'Mozilla/5.0', 'https://api.polyhaven.com/files/'+a]))
J = []
for a, res in (('wood_table_worn', '4k'), ('oak_veneer_02', '4k'), ('rough_linen', '2k'), ('cotton_jersey', '2k')):
    d = api(a)
    for m, o in (('Diffuse', 'diff'), ('Rough', 'rough'), ('nor_gl', 'nor')): J.append((d[m][res]['jpg']['url'], f'assets/{a}_{o}.jpg'))
g = api('potted_plant_04')['gltf']['2k']['gltf']; J.append((g['url'], 'assets/plant/plant.gltf')); J += [(v['url'], 'assets/plant/'+k) for k, v in g['include'].items()]
if __name__ == '__main__': list(F.ThreadPoolExecutor(8).map(lambda j: get(*j), J))
