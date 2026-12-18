// Browser entry for e2e/jobs.spec.ts: the job system as the app wires it, plus a test worker.
import { createAppScheduler } from '../../apps/web/src/jobs/scheduler';
import { classifyError, createModuleWorker, JobScheduler } from '../../packages/jobs/src/index';
import testWorkerUrl from './test.worker.ts?worker&url';

const longTasks: { start: number; duration: number }[] = [];
const violations: string[] = [];
document.addEventListener('securitypolicyviolation', (e) => {
  violations.push(`${e.violatedDirective} ${e.blockedURI}`);
});
if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      longTasks.push({ start: entry.startTime, duration: entry.duration });
    }
  }).observe({ type: 'longtask', buffered: true });
}

const harness = {
  createAppScheduler,
  JobScheduler,
  createModuleWorker,
  classifyError,
  testWorkerUrl,
  longTasks,
  violations,
  longTaskSupport: PerformanceObserver.supportedEntryTypes.includes('longtask'),
};

declare global {
  interface Window {
    anypdfJobs: typeof harness;
  }
}

window.anypdfJobs = harness;
