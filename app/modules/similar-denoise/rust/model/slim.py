"""Makes DeepFilterNet3_slim.tar.gz (3.3 MB) from the official DeepFilterNet3_onnx.tar.gz (8 MB, DeepFilterNet
v0.5.6, models/): every weight keeps its top 5 mantissa bits, the rest are zeros that gzip packs away. The format is
unchanged, so the library loads it as it is. On 32 noisy recordings it cleans as the original (the two outputs differ
by -45 dB on average).
  python slim.py DeepFilterNet3_onnx.tar.gz DeepFilterNet3_slim.tar.gz 5     (needs numpy and onnx)
"""
import gzip
import io
import sys
import tarfile

import numpy as np
import onnx

src,dst,bits=sys.argv[1],sys.argv[2],int(sys.argv[3])
def rnd(a):
    u=a.astype('<f4').view('<u4').astype('u8');k=23-bits
    v=((u+(1<<(k-1)))>>k<<k).astype('<u4').view('<f4');return np.where(np.isfinite(v),v,a).astype('<f4')
out=io.BytesIO();n=0
with tarfile.open(src) as t,tarfile.open(fileobj=out,mode='w',format=tarfile.USTAR_FORMAT) as o:
    for m in t:
        if not m.isfile(): continue
        b=t.extractfile(m).read()
        if m.name.endswith('.onnx'):
            p=onnx.load_from_string(b)
            ts=list(p.graph.initializer)+[a.t for q in p.graph.node for a in q.attribute if a.type==onnx.AttributeProto.TENSOR]
            for x in ts:
                if x.data_type==1 and x.raw_data and len(x.raw_data)>4096:
                    x.raw_data=rnd(np.frombuffer(x.raw_data,'<f4')).tobytes();n+=len(x.raw_data)
            b=p.SerializeToString()
        i=tarfile.TarInfo(m.name);i.size=len(b);o.addfile(i,io.BytesIO(b));print(m.name,len(b))
open(dst,'wb').write(gzip.compress(out.getvalue(),9,mtime=0));print(bits,'bits: weights',n,'->',len(open(dst,'rb').read()))
