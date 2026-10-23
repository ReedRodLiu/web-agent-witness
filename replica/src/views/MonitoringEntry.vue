<template>
  <div class="app-frame">
    <header class="app-header">
      <h1>南平·茶叶气象</h1>
      <nav aria-label="当前模块">
        <RouterLink to="/monitoring" aria-current="page">监测预报</RouterLink>
      </nav>
    </header>
    <main id="main-content">
      <section aria-labelledby="page-title" class="entry-card">
        <h2 id="page-title">监测预报</h2>
        <p>应用入口与路由已就绪，页面内容将在后续实现阶段接入。</p>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';
</script>
