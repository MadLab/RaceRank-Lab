"""Write an ORR collection from a source import using the Lab's shared writer."""
import json
import os
from pathlib import Path
import subprocess


def write_collection(path, name, events, provenance=None):
    payload = json.dumps(dict(name=name, events=events, provenance=provenance)).encode()
    archive = subprocess.run(["node", Path(__file__).with_name("pack-import.mjs")],
                             input=payload, stdout=subprocess.PIPE, check=True)
    with open(path, "wb", opener=lambda filename, flags: os.open(filename, flags, 0o600)) as output:
        output.write(archive.stdout)
