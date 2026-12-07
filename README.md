# WarehouseX — Intelligent Warehouse Robot & Automated Order Fulfillment System (Web Edition)

Web migration of the **WarehouseX** C++17 data-structures & algorithms engine into a React + TypeScript + Vite application running on port `3000`.

## Modules Ported

1. **Module 1 — Warehouse Layout & Pathway Management**: Weighted undirected graph (`RACK`, `PACKING`, `CHARGING`), interactive SVG topology map, BFS connectivity check, deterministic Dijkstra shortest-path routing, and pathway block/reopen/remove controls.
2. **Module 2 — Product Inventory & Storage Rack Management**: Height-balanced AVL tree (`LL`/`RR`/`LR`/`RL` rotations) with numeric-aware `compareIds`, per-rack stock & reservation ledgers, nearest-reachable-rack stock allocation, reorder alerts, and live AVL tree shape visualizer.
3. **Module 3 — Customer Order Management**: Master order list with status state machine (`Pending`, `Reserved`, `Assigned`, `Partially Fulfilled`, `Completed`, `Cancelled`) and FCFS pending queue (`enqueue`, `enqueueFront`, mid-queue cancellation, partial remainder requeue).
4. **Module 4 — Robot Fleet Management**: `Picker`, `Carrier`, and `HeavyDuty` robot capacity/weight eligibility rules, battery tracking, `[NEEDS CHARGING]` alerts (`< 20%`), manual task assignment, and maintenance controls.
5. **Module 5 — Picking Plan Generation**: Nearest-reachable-rack heuristic, whole-unit multi-trip splitting, optimal robot selection (`fewest trips → shortest distance → smallest RobotID`), and atomic stock reservation.
6. **Module 6 — Picking & Delivery Execution**: Validate-first trip execution, idempotent stop collection, live route recalculation on blocked paths, and assignment cancellation with front-of-queue re-insertion.
7. **Module 7 — Robot Battery & Charging Management**: Multi-slot charging stations (`C01`, `C02`) with per-station FIFO waiting queues and automatic next-in-line promotion upon charging completion.
8. **Module 8 — Operation History & Undo Management**: Custom LIFO undo stack for stock quantity updates, pathway blocks, and robot maintenance toggles with consistency validation, plus startup diagnostics from the original `*.txt` datasets.

## Running Locally

```bash
npm install
npm run dev
```
