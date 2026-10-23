import { createApp } from 'vue';
import { createPinia } from 'pinia';
import 'ant-design-vue/dist/reset.css';
import 'leaflet/dist/leaflet.css';
import 'vxe-table/lib/style.css';
import './styles.css';
import { VxeTable, VxeColumn } from 'vxe-table';
import App from './App.vue';
import { router } from './router';

createApp(App).use(createPinia()).use(router).use(VxeTable).use(VxeColumn).mount('#app');
