"""The beauty engine on a computer: the phones' own C++ and shaders (../cpp) on a picture, for the before/after sheets
(docs/GUZELLIK.md, "Bilgisayarda deneme"). Windows, with: moderngl, numpy, pillow, ai-edge-litert, ziglang.

  python -m ziglang c++ -shared -O2 -std=c++17 -Itools -Icpp -o sb.dll cpp/sb_{look,face,warp,engine,gl}.cpp -lopengl32
  Beauty('sb.dll', models_folder).picture(image, {'smooth': .6}, look=[...], strength=.6)
"""
import ctypes as C
import json
import os
import re

import moderngl
import numpy as np
from ai_edge_litert.interpreter import Interpreter

HERE = os.path.dirname(os.path.abspath(__file__))
FP = C.POINTER(C.c_float)
RUN = C.CFUNCTYPE(C.c_int, C.c_void_p, C.c_int, FP, C.POINTER(FP), C.POINTER(FP))
MODELS = ['face_detector.tflite', 'face_landmarks_detector.tflite', 'selfie_segmenter.tflite']


def order():
    """The settings' names in the engine's order, read from the app's own list."""
    text = open(os.path.join(HERE, '../../../src/lib/beauty-core.ts'), encoding='utf8').read()
    return re.findall(r"'(\w+)'", text.split('export const ENGINE_ORDER')[1].split('= [')[1].split('];')[0])


class Beauty:
    def __init__(self, dll, models):
        self.gl = moderngl.create_standalone_context()
        L = self.L = C.CDLL(dll)
        for f in ('sb_create', 'sbgl_create'):
            getattr(L, f).restype = C.c_void_p
        self.nets = []
        for m in MODELS:
            n = Interpreter(model_content=open(os.path.join(models, m), 'rb').read(), num_threads=2)
            n.allocate_tensors()
            self.nets.append(n)
        self.keep = {}
        self.run = RUN(self._run)
        self.order = order()
        self.g = C.c_void_p(L.sbgl_create(None))
        assert self.g.value, 'GL'
        self.e = None
        self.fresh()

    def fresh(self):
        if self.e:
            self.L.sb_destroy(self.e)
        self.e = C.c_void_p(self.L.sb_create(self.run, None, 1))
        self.ms = 0.0

    def _run(self, _ctx, model, inp, a, b):
        n = self.nets[model]
        i = n.get_input_details()[0]
        x = np.ctypeslib.as_array(inp, shape=(int(np.prod(i['shape'])),)).reshape(i['shape'])
        n.set_tensor(i['index'], x.astype(np.float32))
        n.invoke()
        outs = [n.get_tensor(o['index']).astype(np.float32).ravel().copy() for o in sorted(n.get_output_details(), key=lambda o: o['name'])]
        if model == 0:
            outs.sort(key=lambda o: -o.size)
        self.keep[model] = outs
        a[0] = outs[0].ctypes.data_as(FP)
        if len(outs) > 1:
            b[0] = outs[1].ctypes.data_as(FP)
        return 0

    def set(self, values=None, look=None, strength=1.0):
        v = np.array([(values or {}).get(k, 0) for k in self.order], np.float32)
        g = np.array(look, np.float32) if look is not None else None
        self.L.sb_set(self.e, v.ctypes.data_as(FP), g.ctypes.data_as(FP) if g is not None else None, C.c_float(strength))

    def frame(self, up, rotation=0, step=33.0):
        """One camera frame: `up` is the upright picture (H, W, 3); the answer is upright again."""
        img = np.ascontiguousarray(np.rot90(up, rotation // 90))
        h, w = img.shape[:2]
        src = self.gl.texture((w, h), 3, np.ascontiguousarray(img[::-1]).tobytes(), alignment=1)
        dst = self.gl.texture((w, h), 4)
        m = np.eye(4, dtype=np.float32)
        self.ms += step
        ok = self.L.sbgl_frame(self.g, self.e, src.glo, 0, m.ctypes.data_as(FP), w, h, rotation, C.c_double(self.ms), dst.glo)
        assert ok >= 0, 'frame'
        out = np.frombuffer(dst.read(), np.uint8).reshape(h, w, 4)[..., :3] if ok else img
        src.release()
        dst.release()
        return np.rot90(out, -(rotation // 90)).copy()

    def picture(self, up, values=None, look=None, strength=1.0, rotation=0, frames=4):
        self.fresh()
        self.set(values, look, strength)
        for _ in range(frames):
            out = self.frame(up, rotation)
        return out

    def face(self, i=0):
        p = np.zeros((478, 3), np.float32)
        return p if self.L.sb_face(self.e, i, p.ctypes.data_as(FP)) else None
