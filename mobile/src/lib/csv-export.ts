import type { Trip, Expense, Milestone } from '../types';

/**
 * Haversine formula to calculate distance between two coordinates in miles
 */
function calculateDistanceMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 3958.8; // Earth's radius in miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Estimate miles driven based on pickup/dropoff coordinates.
 * Multiplies straight-line distance by 1.3 to approximate road distance.
 */
function estimateMiles(trip: Trip): number {
  if (
    trip.pickup_lat == null ||
    trip.pickup_lng == null ||
    trip.dropoff_lat == null ||
    trip.dropoff_lng == null
  ) {
    return 0;
  }
  const direct = calculateDistanceMiles(
    trip.pickup_lat,
    trip.pickup_lng,
    trip.dropoff_lat,
    trip.dropoff_lng,
  );
  return Math.round(direct * 1.3 * 10) / 10;
}

/**
 * Calculate duration in hours between two ISO timestamps
 */
function durationHours(start?: string | null, end?: string | null): number {
  if (!start || !end) return 0;
  const diffMs = new Date(end).getTime() - new Date(start).getTime();
  if (diffMs < 0) return 0;
  return Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
}

/**
 * Format duration as "Xh Ym"
 */
function durationFormatted(start?: string | null, end?: string | null): string {
  if (!start || !end) return '';
  const diffMs = new Date(end).getTime() - new Date(start).getTime();
  if (diffMs < 0) return '';
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * Format an ISO date string for display
 */
function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    return new Date(dateStr).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

function formatCurrency(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/**
 * Calculate expense totals by category for a list of expenses
 */
function calculateExpenseTotals(expenses: Expense[]): {
  total: number;
  fuel: number;
  food: number;
  lodging: number;
  supplies: number;
  other: number;
  count: number;
} {
  const totals = { total: 0, fuel: 0, food: 0, lodging: 0, supplies: 0, other: 0, count: expenses.length };
  for (const expense of expenses) {
    const amount = parseFloat(expense.amount) || 0;
    totals.total += amount;
    switch (expense.category) {
      case 'fuel': totals.fuel += amount; break;
      case 'food': totals.food += amount; break;
      case 'lodging': totals.lodging += amount; break;
      case 'supplies': totals.supplies += amount; break;
      default: totals.other += amount;
    }
  }
  return totals;
}

/** CSV column headers */
function getHeaders(): string[] {
  return [
    'Trip ID',
    'Status',
    'Created Date',
    'Client Name',
    'Pickup Address',
    'Pickup Coordinates',
    'Dropoff Address',
    'Dropoff Coordinates',
    'Estimated Miles',
    'Transport Mode',
    'Scheduled Start',
    'Scheduled End',
    'Scheduled Duration (hrs)',
    'Actual Start',
    'Actual End',
    'Actual Duration (hrs)',
    'Duration Formatted',
    'Agent Name',
    'Parent Name',
    'Clinician Name',
    'Clinician Phone',
    'Clinician Email',
    'Flight Number',
    'Airline',
    // Milestones
    'Team En Route',
    'Arrived at Pickup',
    'Departing with Client',
    'Within 50 Miles',
    'Arrived at Dropoff',
    'Dropoff Complete',
    // Expenses
    'Expense Count',
    'Total Expenses',
    'Fuel Expenses',
    'Food Expenses',
    'Lodging Expenses',
    'Supplies Expenses',
    'Other Expenses',
    // Notes
    'Additional Info',
  ];
}

/**
 * Convert a single Trip to a row of CSV values
 */
function tripToRow(
  trip: Trip,
  milestones: Milestone[],
  expenses: Expense[],
): string[] {
  const getMilestoneTime = (type: string): string => {
    const m = milestones.find((ms) => ms.milestone_type === type);
    return m?.completed_at ? formatDate(m.completed_at) : '';
  };

  const miles = estimateMiles(trip);
  const scheduledHrs = durationHours(trip.scheduled_start, trip.scheduled_end);
  const actualHrs = durationHours(trip.actual_start, trip.actual_end);
  const expenseTotals = calculateExpenseTotals(expenses);

  return [
    trip.id.toString(),
    trip.status,
    formatDate(trip.created_at),
    trip.client_name,
    trip.pickup_location,
    trip.pickup_lat != null && trip.pickup_lng != null
      ? `${trip.pickup_lat}, ${trip.pickup_lng}`
      : '',
    trip.dropoff_location,
    trip.dropoff_lat != null && trip.dropoff_lng != null
      ? `${trip.dropoff_lat}, ${trip.dropoff_lng}`
      : '',
    miles > 0 ? miles.toString() : '',
    trip.transport_mode,
    formatDate(trip.scheduled_start),
    formatDate(trip.scheduled_end),
    scheduledHrs > 0 ? scheduledHrs.toString() : '',
    formatDate(trip.actual_start),
    formatDate(trip.actual_end),
    actualHrs > 0 ? actualHrs.toString() : '',
    durationFormatted(trip.actual_start, trip.actual_end),
    trip.agent_name ?? '',
    trip.parent_name ?? '',
    trip.clinician_name ?? trip.assigned_clinician_name ?? '',
    trip.clinician_phone ?? '',
    trip.clinician_email ?? '',
    trip.flight_number ?? '',
    trip.airline ?? '',
    // Milestones
    getMilestoneTime('team_en_route'),
    getMilestoneTime('arrived_at_pickup'),
    getMilestoneTime('departing_with_client'),
    getMilestoneTime('within_50_miles'),
    getMilestoneTime('arrived_at_dropoff'),
    getMilestoneTime('dropoff_complete'),
    // Expenses
    expenseTotals.count.toString(),
    formatCurrency(expenseTotals.total),
    formatCurrency(expenseTotals.fuel),
    formatCurrency(expenseTotals.food),
    formatCurrency(expenseTotals.lodging),
    formatCurrency(expenseTotals.supplies),
    formatCurrency(expenseTotals.other),
    // Notes
    trip.additional_info ?? '',
  ];
}

/** Escape a value for CSV */
function escapeCSV(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface TripExportData {
  trip: Trip;
  milestones: Milestone[];
  expenses: Expense[];
}

/**
 * Generate CSV content from an array of trips with their milestones and expenses
 */
export function generateTripsCSV(tripsData: TripExportData[]): string {
  const headers = getHeaders();
  const rows = tripsData.map((d) => tripToRow(d.trip, d.milestones, d.expenses));

  const headerLine = headers.map(escapeCSV).join(',');
  const dataLines = rows.map((row) => row.map(escapeCSV).join(','));

  return [headerLine, ...dataLines].join('\n');
}
