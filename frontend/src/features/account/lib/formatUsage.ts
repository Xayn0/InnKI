const MEGABYTE = 1024 * 1024;

const megabytes = new Intl.NumberFormat('en', {
  style: 'unit',
  unit: 'megabyte',
  maximumFractionDigits: 0,
});
const fineMegabytes = new Intl.NumberFormat('en', {
  style: 'unit',
  unit: 'megabyte',
  maximumFractionDigits: 1,
});

export function formatSize(bytes: number): string {
  const size = bytes / MEGABYTE;

  if (bytes > 0 && size < 0.1) return 'less than 0.1 MB';
  return (size < 10 ? fineMegabytes : megabytes).format(size);
}

export function formatRenewal(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}
