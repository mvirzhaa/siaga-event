module.exports = {
  apps: [
    {
      name: 'siaga-event',
      script: 'server.js',
      env: {
        NODE_ENV: 'production',
        PORT: 3002,
        BASE_PATH: '/siaga-event',
      },
    },
  ],
};
