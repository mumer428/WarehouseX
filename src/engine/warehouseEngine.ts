import locationsTxt from '../../locations.txt?raw';
import pathwaysTxt from '../../pathways.txt?raw';
import racksTxt from '../../racks.txt?raw';
import chargersTxt from '../../chargers.txt?raw';
import productsTxt from '../../products.txt?raw';
import inventoryTxt from '../../inventory.txt?raw';
import robotsTxt from '../../robots.txt?raw';
import ordersTxt from '../../orders.txt?raw';

import { ChargerManager } from './charging';
import { Graph, RackRegistry } from './graph';
import { OrderSystem } from './orderSystem';
import { Executor, PlanBuilder, PlanRegistry } from './plannerExecutor';
import { ProductTree } from './productTree';
import { RobotList } from './robotList';
import { LogEntry } from './types';
import { UndoManager } from './undoStack';

export class WarehouseEngine {
  readonly graph = new Graph();
  readonly racks = new RackRegistry();
  readonly products = new ProductTree();
  readonly robots = new RobotList();
  readonly chargers = new ChargerManager();
  readonly orders = new OrderSystem();
  readonly plans = new PlanRegistry();
  readonly undo = new UndoManager();

  readonly builder: PlanBuilder;
  readonly executor: Executor;

  private logs: LogEntry[] = [];
  private logSeq = 1;

  constructor() {
    this.builder = new PlanBuilder(this.graph, this.products, this.racks);
    this.executor = new Executor(
      this.graph,
      this.products,
      this.orders,
      this.robots,
      this.plans
    );
    this.resetToDefaultDatasets();
  }

  log(level: LogEntry['level'], module: string, message: string): void {
    this.logs.unshift({
      id: this.logSeq++,
      level,
      module,
      message,
      timestamp: new Date().toLocaleTimeString([], { hour12: false }),
    });
    if (this.logs.length > 250) {
      this.logs.length = 250;
    }
  }

  getLogs(): LogEntry[] {
    return this.logs;
  }

  clearLogs(): void {
    this.logs = [];
  }

  resetToDefaultDatasets(): void {
    this.graph.clear();
    this.racks.clear();
    this.products.clear();
    this.robots.clear();
    this.chargers.clear();
    this.orders.clear();
    this.plans.clear();
    this.undo.clear();
    this.logs = [];
    this.logSeq = 1;

    this.log('info', 'Bootstrap', 'Loading initial WarehouseX datasets in dependency order...');
    this.graph.loadLocations(locationsTxt, 'locations.txt', (lvl, msg) =>
      this.log(lvl, 'M1:Graph', msg)
    );
    this.graph.loadPathways(pathwaysTxt, 'pathways.txt', (lvl, msg) =>
      this.log(lvl, 'M1:Graph', msg)
    );
    this.racks.loadRacks(racksTxt, this.graph, 'racks.txt', (lvl, msg) =>
      this.log(lvl, 'M1:Racks', msg)
    );
    this.chargers.loadChargers(chargersTxt, this.graph, 'chargers.txt', (lvl, msg) =>
      this.log(lvl, 'M7:Chargers', msg)
    );
    this.products.loadProducts(productsTxt, 'products.txt', (lvl, msg) =>
      this.log(lvl, 'M2:AVL', msg)
    );
    this.products.loadInventory(inventoryTxt, this.racks, 'inventory.txt', (lvl, msg) =>
      this.log(lvl, 'M2:Inventory', msg)
    );
    this.robots.loadRobots(robotsTxt, this.graph, 'robots.txt', (lvl, msg) =>
      this.log(lvl, 'M4:Fleet', msg)
    );
    this.orders.loadOrders(ordersTxt, this.products, 'orders.txt', (lvl, msg) =>
      this.log(lvl, 'M3:Orders', msg)
    );
    this.log('success', 'Bootstrap', 'WarehouseX system initialized and ready.');
  }
}
