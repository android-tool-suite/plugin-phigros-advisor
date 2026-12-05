(() => {
  // Only fixed product text crosses into the host's task list. Account labels, URLs,
  // tokens, filenames, payloads and raw exceptions remain outside this channel.
  const definitions = {
    sync: ['Phigros 云存档同步', '正在同步当前账号的云存档', '云存档已同步到本机'],
    upload: ['上传 Phigros 云存档', '正在备份并上传所选云存档', '云存档已上传并回读核对'],
    catalog: ['Phigros 定数表更新', '正在更新定数表', '定数表已更新'],
    'profile-image': ['生成 Phigros 个人信息图', '正在准备图片预览', '图片预览已生成，尚未保存'],
    'b30-image': ['生成 Phigros B30 图片', '正在准备图片预览', '图片预览已生成，尚未保存'],
    'image-save': ['保存 Phigros 成绩图片', '正在等待图片保存结果', '图片已保存到所选位置'],
    'delete-profile': ['删除 Phigros 档案与历史', '正在删除所选本地档案与历史', '所选档案与历史已删除'],
    logout: ['移除 Phigros 登录状态', '正在移除所选账号的登录状态', '登录状态已移除，本地记录保留'],
  };
  function create(client) {
    const session = crypto.randomUUID();let sequence = 0;
    function report(payload) {
      try { return Promise.resolve(client.call('app.reportOperation', payload)).catch(() => {}); }
      catch { return Promise.resolve(); }
    }
    async function run(kind, action) {
      const definition = definitions[kind];
      if (!definition) throw new Error('未知的 Phigros 操作类型');
      const [label, running, success] = definition, id = `phi.${session}.${(++sequence).toString(36)}`;
      // Dispatch from the user action before any business awaits, but never wait for
      // task reporting to perform or complete the actual write.
      const started = report({id, label, status:'running', detail:running});
      const finish = (status, detail) => { void started.then(() => report({id, label, status, detail})); };
      try {
        const result = await action();
        finish('success', success);
        return result;
      } catch (error) {
        const cancelled = error?.code === 'CANCELLED';
        finish(cancelled ? 'cancelled' : 'failed', cancelled ? '操作已取消' : '未完成，请返回插件查看详情');
        throw error;
      }
    }
    return {run};
  }
  globalThis.createPhigrosOperations = create;
})();
