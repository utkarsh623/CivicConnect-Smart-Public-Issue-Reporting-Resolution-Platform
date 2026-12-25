if (
  process.env.CLOUD_BACKUP_ENABLED === 'true' &&
  process.env.RENDER_SERVICE_NAME === 'civicconnect-demo'
) {
  try {
    const { configure, runDaily, schedule } = require('./cloud-backup.cjs');
    const path = require('node:path');
    process.env.PATH =
      path.resolve(__dirname, '../dist/backup-tools') + path.delimiter + process.env.PATH;
    const config = configure(process.env);
    schedule(
      (now) => runDaily(config, now),
      (message, result) => console.log(message, result),
    );
  } catch {
    console.error('Cloud backup configuration rejected');
  }
}
