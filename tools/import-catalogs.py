"""Import pinned public catalogs using the same adapters as the runtime. No player data."""
import argparse
import re
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--ref', default='157d7cca791aa45580aa0cc990af71021aaac768')
parser.add_argument('--secondary-ref', default='7573969f0235df1d460894518744815cde2d1024')
parser.add_argument('--license-ref', default='ab455cff02dc48b08b1fb0f3120c31a1917d6ab3')
args = parser.parse_args()
for value in [args.ref, args.secondary_ref, args.license_ref]:
    if not re.fullmatch('[0-9a-f]{40}', value):
        parser.error('all refs must be immutable full commit SHAs')
subprocess.run(['node', str(Path(__file__).with_suffix('.mjs')), args.ref, args.secondary_ref, args.license_ref], check=True)
