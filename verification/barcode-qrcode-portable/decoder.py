"""Test-only independent ZXing-C++ decoding. Never used by the UI encoder."""
import io
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/'test-tools'))
import zxingcpp
from PIL import Image

FORMATS={'CODE128':zxingcpp.BarcodeFormat.Code128,'CODE39':zxingcpp.BarcodeFormat.Code39,'EAN13':zxingcpp.BarcodeFormat.EAN13,'EAN8':zxingcpp.BarcodeFormat.EAN8,'UPCA':zxingcpp.BarcodeFormat.UPCA,'QR':zxingcpp.BarcodeFormat.QRCode}


def decode(png,format,expected):
    image=Image.open(io.BytesIO(png)).convert('RGB')
    result=zxingcpp.read_barcode(image,formats=FORMATS[format],text_mode=zxingcpp.TextMode.Plain,try_invert=False)
    raw=result.text if result else None
    # ZXing 3.2 reports the EAN-13 equivalent text even when identifying UPC-A.
    # Remove exactly its one EAN prefix only for an explicitly decoded UPC-A.
    normalized=bool(result and result.format==zxingcpp.BarcodeFormat.UPCA and len(raw)==13 and raw.startswith('0'))
    text=raw[1:] if normalized else raw
    return {'decoder':'ZXing-C++','decoderVersion':'3.2.2','expected':expected,'decoded':text,'rawDecoded':raw,'normalization':'UPC-A explicitly identified; one EAN-13 prefix zero removed' if normalized else None,'decodedBytesHex':result.bytes.hex() if result else None,'format':str(result.format) if result else None,'errorCorrection':result.ec_level if result else None,'width':image.width,'height':image.height,'result':'PASS' if result and result.valid and text==expected else 'FAIL'}
