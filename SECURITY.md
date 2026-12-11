# Política de seguridad

## Versiones con soporte

| Versión | Soporte |
|---|---|
| 0.1.x | Sí |

## Cómo reportar una vulnerabilidad

**No abras un issue público.** Usa *Security → Report a vulnerability* en este repositorio
(avisos privados de GitHub). Incluye versión, pasos para reproducir y el impacto que crees
que tiene.

Compromiso: respuesta inicial en 72 h y, si el fallo se confirma, un aviso conjunto antes de
publicarlo.

## Alcance

Entra en alcance:

- Ejecución de código o de comandos desde el panel o el agente.
- Lectura de ficheros fuera del directorio de publicación.
- Falsificación de estado: que el panel muestre una app en verde cuando no responde.
- Exposición de datos del operador (rutas, catálogo, base de datos).

No entra en alcance: la ausencia de funciones que la v0.1 declara no tener (acciones,
autenticación, multiusuario). Eso está en el roadmap.

## Principios de diseño

1. El proceso que sirve HTML no ejecuta comandos ni monta el socket de Docker.
2. El agente solo acepta verbos cerrados con argumentos validados por esquema.
3. Todo lo que se muestra viene de una fuente verificable: un sondeo, `/proc` o `statfs`.
