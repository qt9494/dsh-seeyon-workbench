/**
 * src/15-brand.js — 品牌文案常量。
 *
 * 注意：作为 DSH 插件安装时**不改 DSH 自己的 logo / 品牌位 / 窗口标题**，
 * 只把名字用在插件自己的页面文案里（页签、连接门、提示语）。
 */

;(function () {
  OA.brand = {
    name: '致远工作台',
    version: '2.0',
    shortName: 'WB',
  }

  /** 兼容旧调用：插件形态下不做任何品牌替换。 */
  OA.registerBrand = function () {
    /* no-op：不改宿主品牌 */
  }
})();