// OpenGL 3.3 core entry points, fetched at run time (Mesa on the console, any driver on a PC).
#pragma once
#define GL_GLEXT_PROTOTYPES 1
#include <SDL.h>
#include <SDL_opengl.h>

#define GL_LIST(X) \
  X(Clear) X(ClearColor) X(ClearDepth) X(Viewport) X(Enable) X(Disable) X(BlendFunc) X(DepthMask) X(DepthFunc) X(CullFace) X(ColorMask) X(PolygonOffset) \
  X(GenTextures) X(DeleteTextures) X(BindTexture) X(ActiveTexture) X(TexImage2D) X(TexParameteri) X(TexParameterf) X(TexParameterfv) X(GenerateMipmap) X(PixelStorei) \
  X(GenBuffers) X(BindBuffer) X(BufferData) X(BufferSubData) X(GenVertexArrays) X(BindVertexArray) X(EnableVertexAttribArray) X(VertexAttribPointer) X(VertexAttribDivisor) \
  X(CreateShader) X(ShaderSource) X(CompileShader) X(GetShaderiv) X(GetShaderInfoLog) X(DeleteShader) X(CreateProgram) X(AttachShader) X(LinkProgram) X(GetProgramiv) X(GetProgramInfoLog) X(UseProgram) \
  X(GetUniformLocation) X(Uniform1i) X(Uniform1f) X(Uniform2f) X(Uniform3f) X(Uniform4f) X(UniformMatrix4fv) \
  X(GenFramebuffers) X(DeleteFramebuffers) X(BindFramebuffer) X(FramebufferTexture2D) X(GenRenderbuffers) X(DeleteRenderbuffers) X(BindRenderbuffer) X(RenderbufferStorageMultisample) X(FramebufferRenderbuffer) X(CheckFramebufferStatus) X(BlitFramebuffer) X(DrawBuffer) X(ReadBuffer) \
  X(DrawArrays) X(DrawElementsInstanced) X(ReadPixels) X(GetString) X(GetError) X(GetIntegerv) X(GetFloatv) X(Finish)

#define X(n) extern decltype(&gl##n) p_gl##n;
GL_LIST(X)
#undef X
bool glLoad();

#ifndef GL_NO_REDIRECT
#define glClear p_glClear
#define glClearColor p_glClearColor
#define glClearDepth p_glClearDepth
#define glViewport p_glViewport
#define glEnable p_glEnable
#define glDisable p_glDisable
#define glBlendFunc p_glBlendFunc
#define glDepthMask p_glDepthMask
#define glDepthFunc p_glDepthFunc
#define glCullFace p_glCullFace
#define glColorMask p_glColorMask
#define glPolygonOffset p_glPolygonOffset
#define glGenTextures p_glGenTextures
#define glDeleteTextures p_glDeleteTextures
#define glBindTexture p_glBindTexture
#define glActiveTexture p_glActiveTexture
#define glTexImage2D p_glTexImage2D
#define glTexParameteri p_glTexParameteri
#define glTexParameterf p_glTexParameterf
#define glTexParameterfv p_glTexParameterfv
#define glGenerateMipmap p_glGenerateMipmap
#define glPixelStorei p_glPixelStorei
#define glGenBuffers p_glGenBuffers
#define glBindBuffer p_glBindBuffer
#define glBufferData p_glBufferData
#define glBufferSubData p_glBufferSubData
#define glGenVertexArrays p_glGenVertexArrays
#define glBindVertexArray p_glBindVertexArray
#define glEnableVertexAttribArray p_glEnableVertexAttribArray
#define glVertexAttribPointer p_glVertexAttribPointer
#define glVertexAttribDivisor p_glVertexAttribDivisor
#define glCreateShader p_glCreateShader
#define glShaderSource p_glShaderSource
#define glCompileShader p_glCompileShader
#define glGetShaderiv p_glGetShaderiv
#define glGetShaderInfoLog p_glGetShaderInfoLog
#define glDeleteShader p_glDeleteShader
#define glCreateProgram p_glCreateProgram
#define glAttachShader p_glAttachShader
#define glLinkProgram p_glLinkProgram
#define glGetProgramiv p_glGetProgramiv
#define glGetProgramInfoLog p_glGetProgramInfoLog
#define glUseProgram p_glUseProgram
#define glGetUniformLocation p_glGetUniformLocation
#define glUniform1i p_glUniform1i
#define glUniform1f p_glUniform1f
#define glUniform2f p_glUniform2f
#define glUniform3f p_glUniform3f
#define glUniform4f p_glUniform4f
#define glUniformMatrix4fv p_glUniformMatrix4fv
#define glGenFramebuffers p_glGenFramebuffers
#define glDeleteFramebuffers p_glDeleteFramebuffers
#define glBindFramebuffer p_glBindFramebuffer
#define glFramebufferTexture2D p_glFramebufferTexture2D
#define glGenRenderbuffers p_glGenRenderbuffers
#define glDeleteRenderbuffers p_glDeleteRenderbuffers
#define glBindRenderbuffer p_glBindRenderbuffer
#define glRenderbufferStorageMultisample p_glRenderbufferStorageMultisample
#define glFramebufferRenderbuffer p_glFramebufferRenderbuffer
#define glCheckFramebufferStatus p_glCheckFramebufferStatus
#define glBlitFramebuffer p_glBlitFramebuffer
#define glDrawBuffer p_glDrawBuffer
#define glReadBuffer p_glReadBuffer
#define glDrawArrays p_glDrawArrays
#define glDrawElementsInstanced p_glDrawElementsInstanced
#define glReadPixels p_glReadPixels
#define glGetString p_glGetString
#define glGetError p_glGetError
#define glGetIntegerv p_glGetIntegerv
#define glGetFloatv p_glGetFloatv
#define glFinish p_glFinish
#endif
