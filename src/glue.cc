// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 jmnu4245 — https://github.com/jmnu4245/singular-web
// Pegamento entre Singular y JavaScript.
//
//   sw_init()      arranca el intérprete (una vez).
//   sw_eval(code)  ejecuta `code` en el nivel superior, como el comando
//                  execute() de Singular: las variables y anillos que se
//                  definan siguen vivos en la siguiente llamada.
//
// La salida no se devuelve al final: cada trozo se manda a JS en cuanto
// Singular lo escribe (Module.swEmit(tipo, texto)), así una celda larga
// va mostrando resultados mientras calcula.

#include "Singular/libsingular.h"
#include "Singular/fevoices.h"
#include "Singular/ipshell.h"
#include "resources/feFopen.h"
#include "reporter/reporter.h"

#include <emscripten.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <sys/stat.h>
#include "kernel/oswrapper/feread.h"

extern int yyparse(void);
EXTERN_VAR int inerror;

enum { OUT = 0, ERR = 1, WARN = 2 };

EM_JS(void, js_emit, (int kind, const char *s), {
  Module.swEmit(kind, UTF8ToString(s));
});

static void cb_out(const char *s) { js_emit(OUT, s); }
static int had_error = 0;
static void cb_err(const char *s) { had_error = 1; js_emit(ERR, s); }
static void cb_warn(const char *s) { js_emit(WARN, s); }

extern "C" {

EMSCRIPTEN_KEEPALIVE int sw_eval(const char *code);

EMSCRIPTEN_KEEPALIVE int sw_init(void)
{
  static bool done = false;
  if (done) return 0;
  done = true;

  // Rutas dentro del sistema de ficheros virtual de Emscripten.
  setenv("TMPDIR", "/tmp", 1);
  setenv("SINGULARPATH", "/LIB", 1);
  setenv("SINGULAR_ROOT_DIR", "/", 1);
  setenv("SINGULAR_BIN_DIR", "/bin", 1);
  setenv("SINGULAR_DEFAULT_DIR", "/", 1);
  setenv("SINGULAR_EXECUTABLE", "/bin/Singular", 1);

  // Singular busca su propio ejecutable para deducir rutas: le damos uno
  // de mentira en el FS virtual.
  mkdir("/bin", 0755);
  FILE *f = fopen("/bin/Singular", "w");
  if (f) fclose(f);
  chmod("/bin/Singular", 0755);

  siInit((char *)"/bin/Singular");
  // Voz base (como en tesths.cc). Si un error corta la celda, el parser
  // vuelve a ella: que lea EOF en vez de intentar leer de stdin.
  currentVoice = feInitStdin(NULL);
  fe_fgets_stdin = fe_fgets_dummy;


  PrintS_callback = cb_out;
  WerrorS_callback = cb_err;
  WarnS_callback = cb_warn;

  // Como el kernel de Jupyter: sin avisos de «redefining» ni «loaded lib».
  sw_eval("option(noredefine); option(noloadLib);");
  return 0;
}

// Devuelve 0 si todo fue bien y 1 si hubo algún error.
EMSCRIPTEN_KEEPALIVE int sw_eval(const char *code)
{
  size_t n = strlen(code);
  char *s = (char *)omAlloc(n + 16);
  memcpy(s, code, n);
  strcpy(s + n, "\n;RETURN();\n");

  had_error = 0;
  errorreported = 0;
  inerror = 0;
  // Tras un error el parser lee EOF de la voz base y Singular la destruye
  // (currentVoice queda en NULL): se vuelve a crear.
  if (currentVoice == NULL) currentVoice = feInitStdin(NULL);
  // Los errores dirán «in or before celda line N» (y no «STDIN line -2»).
  // El nombre se toma de la voz base; newBuffer(BT_execute) resta 2 a la línea.
  if (currentVoice != NULL && currentVoice->prev == NULL
      && (currentVoice->filename == NULL || strcmp(currentVoice->filename, "celda") != 0))
  {
    if (currentVoice->filename != NULL) omFree(currentVoice->filename);
    currentVoice->filename = omStrDup("celda");
  }
  yylineno = 3;
  newBuffer(s, BT_execute);
  int err = yyparse();
  int failed = (err != 0) || had_error || (errorreported != 0) || (inerror != 0);

  // Si un error dejó voces a medias (procs, bucles), volver a la base.
  while (currentVoice != NULL && currentVoice->prev != NULL) exitVoice();
  if (currentVoice != NULL) currentVoice->ifsw = 0;
  errorreported = 0;
  inerror = 0;
  return failed;
}

} // extern "C"
