import { createRouter, createWebHashHistory } from 'vue-router';
import MonitoringEntry from './views/MonitoringEntry.vue';
import WorkbenchEntry from './views/WorkbenchEntry.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/workbench' },
    { path: '/workbench', name: 'workbench', component: WorkbenchEntry },
    { path: '/monitoring', name: 'monitoring', component: MonitoringEntry },
    { path: '/:pathMatch(.*)*', redirect: '/workbench' },
  ],
});
