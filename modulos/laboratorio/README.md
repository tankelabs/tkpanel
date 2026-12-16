# Módulo · Laboratorio

Entorno de prácticas (ciber, redes, sistemas) con la política puesta por escrito.

Un contenedor de laboratorio **cumple** si:

- no publica en `0.0.0.0` (solo loopback o red interna);
- no monta el socket de Docker;
- no es privilegiado ni añade capacidades (`capAdd`);
- tiene límite de memoria y de procesos.

El agente lo comprueba con `inspect` y devuelve `politica.cumple` y `politica.faltan`. Un
contenedor de ataque con privilegios deja de ser laboratorio y pasa a ser un riesgo: la interfaz
lo marca en rojo y no lo cuenta como aislado.
