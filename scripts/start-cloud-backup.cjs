if (process.env.CLOUD_BACKUP_ENABLED === 'true') {
  try {
    const { isPilot, configure, runDaily, schedule } = require('./cloud-backup.cjs');
    if (!isPilot(process.env)) throw new Error('target');
    const path = require('node:path');
    process.env.PATH =
      path.resolve(__dirname, '../dist/backup-tools') + path.delimiter + process.env.PATH;
    const config = configure(process.env);
    schedule(
      (now) => {
        console.log('Cloud backup started', { date: now.toISOString().slice(0, 10) });
        return runDaily(config, now);
      },
      (message, result) => console.log(message, result),
    );
  } catch (error) {
    console.error(
      error.message === 'target'
        ? 'Cloud backup target rejected'
        : 'Cloud backup configuration rejected',
    );
  }
} else {
  console.log('Cloud backup disabled');
}
