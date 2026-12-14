// Runs the Python job worker (python/Dockerfile) on Cloudflare Containers.
// A cron trigger fires every minute; the Durable Object starts one container
// that runs `meraglym.etl.worker --once`: it reaps lost jobs, runs every job that
// is runnable now and exits (queueing the weekly catalogue ingest when due). Overlapping triggers wait for the active run, so at
// most one pass runs at a time. The pass at minute 0 also purges expired data.
import { DurableObject } from "cloudflare:workers";

interface Env {
  JOB_RUNNER: DurableObjectNamespace<JobRunner>;
  DATABASE_URL: string;
  DATABASE_SCHEMA?: string;
  RU_PROXY_URL?: string;
  DATA_RETENTION_DAYS?: string;
  AUDIT_RETENTION_DAYS?: string;
  /** Weekly catalogue ingest source (see python/meraglym/etl/worker.py). */
  CATALOG_URL?: string;
}

export class JobRunner extends DurableObject<Env> {
  private currentRun: Promise<void> | undefined;

  run(purge: boolean): Promise<void> {
    this.currentRun ??= this.runOnce(purge).finally(() => {
      this.currentRun = undefined;
    });
    return this.currentRun;
  }

  private async runOnce(purge: boolean): Promise<void> {
    if (!this.env.DATABASE_URL) {
      throw new Error("Set the DATABASE_URL secret: wrangler secret put DATABASE_URL");
    }
    const container = this.ctx.container!;
    if (!container.running) {
      const env: Record<string, string> = {
        DATABASE_URL: this.env.DATABASE_URL,
        WORKER_PURGE: purge ? "1" : "0",
      };
      for (const key of ["DATABASE_SCHEMA", "RU_PROXY_URL", "DATA_RETENTION_DAYS", "AUDIT_RETENTION_DAYS", "CATALOG_URL"] as const) {
        const value = this.env[key];
        if (value) env[key] = value;
      }
      container.start({
        image: container.images.base,
        instance: "basic",
        // The adapters reach public sources and the database over the Internet.
        enableInternet: true,
        entrypoint: ["/app/.venv/bin/python", "-m", "meraglym.etl.worker", "--once"],
        env,
      });
    }
    await container.monitor();
  }
}

export default {
  fetch(): Response {
    return new Response("meraglym job runner: runs queued jobs on a schedule.\n");
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const purge = new Date(controller.scheduledTime).getUTCMinutes() === 0;
    await env.JOB_RUNNER.getByName("job-runner").run(purge);
  },
} satisfies ExportedHandler<Env>;
