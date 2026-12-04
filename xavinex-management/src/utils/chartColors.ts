export const chartColors = {
  blue: 'var(--brand-blue)',
  blueStroke: 'var(--brand-blue-dark)',
  orange: 'var(--brand-orange)',
  orangeStroke: 'var(--brand-orange-dark)',
  green: 'var(--success)',
  greenStroke: 'var(--success-stroke)',
  red: 'var(--error)',
  redStroke: 'var(--error-stroke)',
  navy: 'var(--navy)',
  grid: 'var(--line)',
  label: 'var(--muted)',
  white: 'var(--white)',
};

export const chartCategoryColors = [
  chartColors.blue,
  chartColors.orange,
  chartColors.green,
  chartColors.navy,
  'var(--brand-orange-secondary)',
  'var(--brand-blue-secondary)',
  chartColors.red,
  chartColors.blueStroke,
];

export const projectStatusChartColors: Record<string, string> = {
  Completed: chartColors.green,
  'In Progress': chartColors.blue,
  Queued: chartColors.navy,
  'On Hold': chartColors.orange,
  Cancelled: chartColors.red,
};
