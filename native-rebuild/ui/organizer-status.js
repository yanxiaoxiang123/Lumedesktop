import {t} from './localization.js';

export function organizerStatus(state){
  if(state.organizerStatus==='saving')return typeof state.organizerPending==='boolean'
    ? state.organizerPending?t('正在开启...','Starting...'):t('正在关闭...','Stopping...')
    : '';
  if(state.organizerStatus==='loading')return t('正在读取设置...','Loading settings...');
  if(state.organizerStatus==='unavailable')return t('桌面宿主未连接，图标收纳设置未保存','Desktop host disconnected. Icon organizer settings were not saved.');
  if(state.organizerStatus==='error')return {
    runtime:t('图标收纳启动失败，请检查安装文件','Could not start the icon organizer. Check the installation files.'),save:t('图标收纳设置保存失败，已恢复此前设置，请重试','Could not save icon organizer settings. Previous settings restored. Please try again.'),
    rollback:t('图标收纳恢复失败，请重新启用组件','Could not restore the icon organizer. Enable the widget again.'),editor:t('收纳标题编辑器启动失败，请重试','Could not open the organizer title editor. Please try again.'),
    open:t('无法打开收纳项目，请检查默认应用和访问权限','Could not open the item. Check the default app and access permissions.'),invalid:t('收纳项目无效，请选择有效的本地文件或文件夹','Invalid item. Select a valid local file or folder.'),
    recycle:t('部分图标未移入回收站，已保留在收纳中','Some icons could not be recycled and remain in the collection.'),
    target:t('收纳项目不存在或无法访问，请检查原文件','The item is missing or inaccessible. Check the original file.'),limit:t('收纳框数量已达上限，请合并或关闭空收纳框后重试','The collection limit has been reached. Merge collections or close empty collections and try again.'),
  }[state.organizerError]||t('图标收纳配置读取失败，当前使用默认设置；尚未保存','Could not load icon organizer settings. Using defaults; not yet saved.');
  if(state.organizerLoadStatus==='recovered')return t('已从备份恢复图标收纳配置，尚未保存到主配置','Icon organizer settings restored from backup; not yet saved to the main configuration.');
  if(state.organizerMaterialStatus==='transparent-fallback')return t('当前使用兼容材质','Using a compatible material.');
  return '';
}
export function organizerNotice(state,{previousStatus,hasInlineStatus=false}={}){
  if(hasInlineStatus)return null;
  if(['error','unavailable','recovered'].includes(state.organizerStatus))return organizerStatus(state);
  if(state.organizerStatus==='saved'&&previousStatus==='saving')return !state.organizer.enabled&&!state.organizer.running
    ?t('图标收纳已关闭','Icon organizer closed')
    :t('图标收纳设置已应用并保存','Icon organizer settings applied and saved');
  return null;
}
