"""Decode the actual browser/export artifacts, independently from the JS encoder."""
import importlib.util
import json
from pathlib import Path

import pytest

ROOT=Path(__file__).resolve().parents[2]
PORTABLE=ROOT/'verification/barcode-qrcode-portable'
EVIDENCE=PORTABLE/'evidence'
if not (EVIDENCE/'decoding-results.json').exists() or not (ROOT/'verification/barcode-qrcode-erp-downloads.json').exists():
    pytest.skip('Optional local browser/export evidence is not distributed; run the barcode browser checks to regenerate it.', allow_module_level=True)
spec=importlib.util.spec_from_file_location('barcode_decoder',PORTABLE/'decoder.py')
decoder=importlib.util.module_from_spec(spec)
spec.loader.exec_module(decoder)
CASES=json.loads((EVIDENCE/'decoding-results.json').read_text(encoding='utf-8'))['cases']
ERP=json.loads((ROOT/'verification/barcode-qrcode-erp-downloads.json').read_text(encoding='utf-8'))['cases']


@pytest.mark.parametrize('case',CASES,ids=[row['case']+'-'+row['kind'] for row in CASES])
def test_actual_preview_and_export_artifact(case):
    png=(EVIDENCE/(case['case']+'-'+case['kind']+'.png')).read_bytes()
    result=decoder.decode(png,case['requestedFormat'],case['expected'])
    assert result['result']=='PASS'
    assert result['decoded']==case['expected']
    if case.get('requestedErrorCorrection'):
        assert result['errorCorrection']==case['requestedErrorCorrection']
    if case['requestedFormat']=='UPCA':
        assert result['format']=='UPC-A'
        assert result['rawDecoded']=='0'+case['expected']
        assert result['normalization'] is not None
    if case['kind']=='svg':
        svg=(EVIDENCE/(case['case']+'-svg.svg')).read_text(encoding='utf-8')
        assert '<svg' in svg and '<path' in svg and 'http://127.0.0.1:8010' not in svg


@pytest.mark.parametrize('case',ERP,ids=[row['file'] for row in ERP])
def test_actual_erp_download(case):
    format='CODE128' if case['format']=='Code 128' else 'QR'
    result=decoder.decode((EVIDENCE/case['file']).read_bytes(),format,case['expected'])
    assert result['result']=='PASS' and result['decoded']==case['expected']


def test_format_and_error_correction_coverage():
    assert {row['requestedFormat'] for row in CASES}==set(decoder.FORMATS)
    for format in decoder.FORMATS:
        assert {row['kind'] for row in CASES if row['case']=='format-'+format}=={'preview','png','svg'}
    assert {row['errorCorrection'] for row in CASES if row['case'].startswith('qr-level-')}=={'L','M','Q','H'}
    assert not any(row['result']!='PASS' for row in CASES)
