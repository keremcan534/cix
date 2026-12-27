"""selfie_segmenter.tflite as Google publishes it ends in an operation only MediaPipe has (Convolution2DTransposeBias).
This writes the same network with TensorFlow Lite's own TRANSPOSE_CONV in its place, so the plain library runs it; the
weights stay as they are, and the two must answer alike.

  python tools/standard_ops.py <google's selfie_segmenter.tflite> models/selfie_segmenter.tflite
"""
import struct
import sys

import flatbuffers
import numpy as np
from ai_edge_litert import schema_py_generated as s
from ai_edge_litert.interpreter import Interpreter

src = open(sys.argv[1], 'rb').read()
m = s.ModelT.InitFromObj(s.Model.GetRootAsModel(src, 0))
g = m.subgraphs[0]
for o in g.operators:
    if m.operatorCodes[o.opcodeIndex].customCode != b'Convolution2DTransposeBias':
        continue
    padding, stride_w, stride_h = struct.unpack('<3i', bytes(o.customOptions))
    code = s.OperatorCodeT()
    code.builtinCode = code.deprecatedBuiltinCode = s.BuiltinOperator.TRANSPOSE_CONV
    code.version = 3  # the first with a bias
    m.operatorCodes.append(code)
    o.opcodeIndex = len(m.operatorCodes) - 1
    shape = s.BufferT()
    shape.data = np.frombuffer(np.array(g.tensors[o.outputs[0]].shape, '<i4').tobytes(), np.uint8)
    m.buffers.append(shape)
    t = s.TensorT()
    t.shape, t.type, t.buffer, t.name = np.array([4], np.int32), s.TensorType.INT32, len(m.buffers) - 1, b'output_shape'
    g.tensors.append(t)
    x, weights, bias = o.inputs
    o.inputs = np.array([len(g.tensors) - 1, weights, x, bias], np.int32)
    opt = s.TransposeConvOptionsT()
    opt.padding = {1: s.Padding.SAME, 2: s.Padding.VALID}[padding]
    opt.strideW, opt.strideH = stride_w, stride_h
    o.builtinOptionsType, o.builtinOptions = s.BuiltinOptions.TransposeConvOptions, opt
    o.customOptions = None
b = flatbuffers.Builder(len(src) + 4096)
b.Finish(m.Pack(b), b'TFL3')
out = bytes(b.Output())


def run(model, x):
    n = Interpreter(model_content=model)
    n.allocate_tensors()
    n.set_tensor(n.get_input_details()[0]['index'], x)
    n.invoke()
    return n.get_tensor(n.get_output_details()[0]['index'])


for seed in range(4):
    r = np.random.default_rng(seed)
    x = np.kron(r.random((1, 16, 16, 3)), np.ones((1, 16, 16, 1))).astype(np.float32)
    worst = np.abs(run(src, x) - run(out, x)).max()
    assert worst < 2e-3, worst
open(sys.argv[2], 'wb').write(out)
print('ok', len(src), len(out), 'largest difference', worst)
