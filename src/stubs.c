// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 jmnu4245 — https://github.com/jmnu4245/singular-web
// Semáforos con nombre: Singular los usa para procesos en paralelo
// (links ssi, parallel.lib), que no existen en el navegador. Basta con
// que el enlazador los encuentre; con un solo proceso nunca se bloquean.
#include <semaphore.h>
#include <stdarg.h>

static sem_t fake_sem;
sem_t *sem_open(const char *name, int oflag, ...) { (void)name; (void)oflag; return &fake_sem; }
int sem_unlink(const char *name) { (void)name; return 0; }
int sem_getvalue(sem_t *sem, int *sval) { (void)sem; if (sval) *sval = 1; return 0; }
