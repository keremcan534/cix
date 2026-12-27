// OpenGL on a Windows computer for the drawing test (tools/render.py): the functions sb_gl.cpp uses, asked of the driver.
#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <GL/gl.h>
#include <GL/glext.h>
#define SB_GL_FNS(X) \
  X(PFNGLCREATESHADERPROC, glCreateShader) X(PFNGLSHADERSOURCEPROC, glShaderSource) X(PFNGLCOMPILESHADERPROC, glCompileShader) \
  X(PFNGLGETSHADERIVPROC, glGetShaderiv) X(PFNGLGETSHADERINFOLOGPROC, glGetShaderInfoLog) X(PFNGLCREATEPROGRAMPROC, glCreateProgram) \
  X(PFNGLATTACHSHADERPROC, glAttachShader) X(PFNGLLINKPROGRAMPROC, glLinkProgram) X(PFNGLDELETESHADERPROC, glDeleteShader) \
  X(PFNGLGETPROGRAMIVPROC, glGetProgramiv) X(PFNGLUSEPROGRAMPROC, glUseProgram) X(PFNGLGETUNIFORMLOCATIONPROC, glGetUniformLocation) \
  X(PFNGLUNIFORM1IPROC, glUniform1i) X(PFNGLUNIFORM4FPROC, glUniform4f) X(PFNGLUNIFORM4FVPROC, glUniform4fv) X(PFNGLUNIFORM3FVPROC, glUniform3fv) \
  X(PFNGLUNIFORMMATRIX4FVPROC, glUniformMatrix4fv) X(PFNGLGENFRAMEBUFFERSPROC, glGenFramebuffers) X(PFNGLBINDFRAMEBUFFERPROC, glBindFramebuffer) \
  X(PFNGLFRAMEBUFFERTEXTURE2DPROC, glFramebufferTexture2D) X(PFNGLCHECKFRAMEBUFFERSTATUSPROC, glCheckFramebufferStatus) \
  X(PFNGLDELETEFRAMEBUFFERSPROC, glDeleteFramebuffers) X(PFNGLINVALIDATEFRAMEBUFFERPROC, glInvalidateFramebuffer) X(PFNGLACTIVETEXTUREPROC, glActiveTexture) \
  X(PFNGLBINDBUFFERPROC, glBindBuffer) X(PFNGLGENBUFFERSPROC, glGenBuffers) X(PFNGLBUFFERDATAPROC, glBufferData) X(PFNGLDELETEBUFFERSPROC, glDeleteBuffers) \
  X(PFNGLENABLEVERTEXATTRIBARRAYPROC, glEnableVertexAttribArray) X(PFNGLDISABLEVERTEXATTRIBARRAYPROC, glDisableVertexAttribArray) \
  X(PFNGLVERTEXATTRIBPOINTERPROC, glVertexAttribPointer) X(PFNGLGENVERTEXARRAYSPROC, glGenVertexArrays) X(PFNGLBINDVERTEXARRAYPROC, glBindVertexArray) \
  X(PFNGLDELETEVERTEXARRAYSPROC, glDeleteVertexArrays) X(PFNGLTEXIMAGE3DPROC, glTexImage3D) X(PFNGLDELETEPROGRAMPROC, glDeleteProgram)
#define X(t, n) static t n;
SB_GL_FNS(X)
#undef X
static bool sb_gl_load() {
  typedef PROC(WINAPI * Get)(LPCSTR);
  Get get = (Get)(void *)GetProcAddress(LoadLibraryA("opengl32.dll"), "wglGetProcAddress");
  bool ok = get != nullptr;
#define X(t, n) ok = ok && (n = (t)(void *)get(#n)) != nullptr;
  SB_GL_FNS(X)
#undef X
  return ok;
}
#define SB_GL_LOAD(l) ((void)(l), sb_gl_load())
