module.exports = {
  apps: [
    {
      name: 'localchat',
      script: './server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_restarts: 10,
      restart_delay: 1500,
      windowsHide: true,
      env: {
        NODE_ENV: 'production',
        PORT: 3000
      }
    }
  ]
};
