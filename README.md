# LegoAgent Corp

Oficina virtual 3D estilo **LEGO** (isométrica, 2 niveles) en el navegador que funciona como una mini empresa real para tus agentes de IA, ejecutándose de forma nativa en **Windows 10/11** y conectada en local a **Google Antigravity** y **Cursor**.

## Inicio rápido en Windows (PowerShell)

1. Copia `.env.example` a `.env.local` (opcional si solo usas Modo Simulación):
   ```powershell
   Copy-Item .env.example .env.local
   ```
2. Inicia Frontend (`127.0.0.1:3000`) y Puente Local (`ws://127.0.0.1:55211`, `http://127.0.0.1:55212`) con un solo comando:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start.ps1
   ```
3. Abre **http://127.0.0.1:3000** en tu navegador.
4. Para detener ambos servicios limpiamente sin dejar procesos colgados:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\stop.ps1
   ```

## Comandos de validación

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

## Arquitectura
- `shared/`: Tipos de dominio, organigrama (5 departamentos / 12 agentes), contrato WebSocket, máquina de estados por prioridad (`meeting > a2a > desk > review > idle`) y motor determinista.
- `src/`: Frontend Next.js (App Router), store en Zustand (Modo Dual: Simulación + Puente Real), HUD, Kanban de 6 columnas, Live Screen-Peeking modal, NavMesh (`three-pathfinding`) y escena 3D LEGO con minifiguras articuladas.
- `bridge/`: Servidor local Node.js (TypeScript) vinculado exclusivamente a `127.0.0.1`, watcher de logs con `chokidar`, y runner de CLI Windows (`windowsHide: true`, resolución `.cmd`/`.exe`, limpieza por árbol con `taskkill /T /F`).


## Changelog & Entregables
- **3. Diseño de arquitectura y deuda técnica**: Revisión completada de módulos críticos (WhatsApp, Wompi, Supabase, pasarelas), eliminación de cuellos de botella transaccionales y definición de refactorizaciones seguras con typecheck y cobertura verde.
