export enum LocationType {
  RACK = 'RACK',
  PACKING = 'PACKING',
  CHARGING = 'CHARGING',
}

export enum PathStatus {
  OPEN = 'OPEN',
  BLOCKED = 'BLOCKED',
}

export enum OrderStatus {
  PENDING = 'Pending',
  RESERVED = 'Reserved',
  ASSIGNED = 'Assigned',
  PARTIAL = 'Partially Fulfilled',
  COMPLETED = 'Completed',
  CANCELLED = 'Cancelled',
}

export enum RobotType {
  PICKER = 'Picker',
  CARRIER = 'Carrier',
  HEAVY = 'HeavyDuty',
}

export enum RobotStatus {
  AVAILABLE = 'Available',
  ASSIGNED = 'Assigned',
  WAIT_CHARGE = 'Waiting for Charging',
  CHARGING = 'Charging',
  UNAVAILABLE = 'Unavailable',
}

export const SAFETY_RESERVE = 10.0;
export const LOW_BATTERY = 20.0;
export const RATE_PICKER = 0.20;
export const RATE_CARRIER = 0.25;
export const RATE_HEAVY = 0.35;
export const NO_ROUTE = -1;
export const MAX_SLOTS = 10;
export const EPS = 1e-6;

export interface Edge {
  toId: string;
  distance: number;
  status: PathStatus;
}

export interface LocationNode {
  id: string;
  name: string;
  type: LocationType;
  edges: Edge[];
}

export interface Route {
  stops: string[];
  totalDistance: number;
}

export interface RackLocMapping {
  rackId: string;
  locationId: string;
}

export interface ReservationRecord {
  orderId: string;
  qty: number;
}

export interface RackEntry {
  rackId: string;
  total: number;
  reserved: number;
  reservations: ReservationRecord[];
}

export interface ProductNode {
  id: string;
  name: string;
  unitWeight: number;
  reorderLevel: number;
  racks: RackEntry[];
  left: ProductNode | null;
  right: ProductNode | null;
  height: number;
}

export interface AllocationStep {
  rackId: string;
  qty: number;
}

export interface OrderItem {
  productId: string;
  qty: number;
  delivered: number;
}

export interface Order {
  id: string;
  customerId: string;
  status: OrderStatus;
  items: OrderItem[];
  assignedRobotId: string;
}

export interface Robot {
  id: string;
  type: RobotType;
  locationId: string;
  battery: number;
  maxCapacity: number;
  status: RobotStatus;
  assignedTask: string;
}

export interface Stop {
  rackId: string;
  rackLocation: string;
  productId: string;
  qty: number;
  collected: boolean;
}

export interface Leg {
  route: Route;
  weightCarried: number;
}

export interface Trip {
  tripNo: number;
  startLoc: string;
  stops: Stop[];
  legs: Leg[];
  packingId: string;
  totalDistance: number;
  totalWeight: number;
  batteryUse: number;
  done: boolean;
}

export interface PickingPlan {
  orderId: string;
  robotId: string;
  partial: boolean;
  trips: Trip[];
  tripCount: number;
  totalDistance: number;
  totalBattery: number;
}

export interface ChargingStation {
  id: string;
  locationId: string;
  totalSlots: number;
  slots: (string | null)[];
  waiting: string[];
}

export type OpType = 'OP_QTY_UPDATE' | 'OP_BLOCK_PATH' | 'OP_ROBOT_MAINT';

export interface OpRecord {
  id: string;
  type: OpType;
  productId?: string;
  rackId?: string;
  oldQty?: number;
  newQty?: number;
  locA?: string;
  locB?: string;
  robotId?: string;
  oldRobotStatus?: RobotStatus;
  timestamp: string;
}

export interface LogEntry {
  id: number;
  level: 'info' | 'warn' | 'error' | 'success';
  module: string;
  message: string;
  timestamp: string;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
}
