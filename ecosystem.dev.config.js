module.exports = {
  apps: [
    {
      name: 'pdf-rag-backend',
      cwd: './backend',
      script: 'uvicorn',
      args: 'main:app --reload --host 0.0.0.0 --port 55555',
      interpreter: 'python',
      env: {
        PYTHONUNBUFFERED: '1',
        CUDA_VISIBLE_DEVICES: '1',  // Use GPU 1
      },
      watch: false,
      autorestart: true,
    },
    {
      name: 'pdf-rag-frontend',
      cwd: './frontend',
      script: 'npm',
      args: 'run dev -- --port 55556',
      interpreter: 'none',
      env: {
        NODE_ENV: 'development',
      },
      watch: false,
      autorestart: true,
    },
  ],
};
