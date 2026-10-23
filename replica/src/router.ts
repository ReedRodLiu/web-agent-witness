import { createRouter, createWebHashHistory } from 'vue-router';
import MonitoringEntry from './views/MonitoringEntry.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/monitoring' },
    { path: '/monitoring', name: 'monitoring', component: MonitoringEntry },
    { path: '/:pathMatch(.*)*', redirect: '/monitoring' },
  ],
});
