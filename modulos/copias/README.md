# Módulo · Copias

Copia diaria de las **rutas declaradas** de cada app, con retención de 7 días.

- Lo dispara un temporizador del sistema (04:05 UTC) y llama al agente con `--copia`.
- Cada copia es un `tar.gz` con manifiesto y `sha256`; la restauración se niega si el hash no
  cuadra y conserva lo anterior junto al destino.
- **Copiar no es fotografiar.** La copia cubre las carpetas declaradas. La *foto* cubre el
  contenedor entero (definición + sistema de ficheros + volúmenes) y es siempre manual, porque
  puede ocupar gigas.
