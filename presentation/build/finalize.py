"""Strip ZIP folder entries from the deck, then export the PDF with Microsoft PowerPoint.

pptxgenjs writes directory entries into the package; cloud viewers can fail to open such files.
PowerPoint itself renders the PDF so the PDF matches what presenters will see.
"""

import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DECK = ROOT / "SwingSight.pptx"
PDF = ROOT / "SwingSight.pdf"


def strip_folder_entries():
    with tempfile.TemporaryDirectory() as temporary:
        cleaned = Path(temporary) / DECK.name
        with zipfile.ZipFile(DECK) as source, zipfile.ZipFile(cleaned, "w", zipfile.ZIP_DEFLATED) as target:
            for item in source.infolist():
                if item.filename.endswith("/"):
                    continue
                target.writestr(item, source.read(item.filename))
        shutil.copyfile(cleaned, DECK)


def export_pdf():
    script = (
        "$app = New-Object -ComObject PowerPoint.Application; "
        f"$deck = $app.Presentations.Open('{DECK}', $true, $false, $false); "
        f"$deck.SaveAs('{PDF}', 32); "
        "$deck.Close(); $app.Quit()"
    )
    subprocess.run(["powershell", "-NoProfile", "-Command", script], check=True)


if __name__ == "__main__":
    strip_folder_entries()
    export_pdf()
    print(f"Wrote {DECK} and {PDF}")
