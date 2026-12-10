// Railway stops the old container with SIGTERM on every deploy.
// Node's default is to exit 143, and npm reports that as a failed command.
// Railway then emails a crash even though the new container is healthy.
if (!process.env.HOST) process.env.HOST = "0.0.0.0";

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    process.exit(0);
  });
}
