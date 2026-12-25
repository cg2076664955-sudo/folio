const clientId = 'fddce4bb-80cd-466e-a413-794762741bff';
const authority = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const graphOrigin = 'https://graph.microsoft.com';
const scope = 'https://graph.microsoft.com/Files.ReadWrite.AppFolder';
const wait = (ms, signal) => new Promise((resolve,reject) => {
  if (signal?.aborted) return reject(signal.reason);
  const cancel = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort',cancel);
    resolve();
  },ms);
  signal?.addEventListener('abort',cancel,{once:true});
});

export function createOneDriveClient(request, credentials) {
  let token;
  let expires = 0;
  let root;

  async function oauth(endpoint, fields) {
    return request({
      url:authority + endpoint, method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      data:new URLSearchParams({client_id:clientId,...fields}).toString()
    });
  }

  async function connect(onCode, signal) {
    const start = await oauth('devicecode',{scope:credentials ? scope+' offline_access' : scope});
    if (start.status !== 200) throw Error(start.data?.error_description || '无法发起 Microsoft 登录');
    const code = start.data;
    const deadline = Date.now() + code.expires_in * 1000;
    let interval = Math.max(code.interval || 5, 5);
    onCode({url:code.verification_uri,code:code.user_code});
    let networkFailures = 0;
    while (Date.now() < deadline) {
      await wait(interval * 1000,signal);
      let reply;
      try {
        reply = await oauth('token',{
          grant_type:'urn:ietf:params:oauth:grant-type:device_code',device_code:code.device_code
        });
        networkFailures = 0;
      } catch (error) {
        signal?.throwIfAborted();
        if (++networkFailures >= 3) throw error;
        continue;
      }
      signal?.throwIfAborted();
      if (reply.status === 200 && reply.data?.access_token) {
        token = reply.data.access_token;
        expires = Date.now() + reply.data.expires_in * 1000;
        root = null;
        if(credentials && reply.data.refresh_token) await credentials.saveToken({token:reply.data.refresh_token});
        return;
      }
      if (reply.data?.error === 'slow_down') interval += 5;
      else if (reply.data?.error !== 'authorization_pending') {
        throw Error(reply.data?.error_description || 'Microsoft 登录未完成');
      }
    }
    throw Error('登录代码已过期，请重新连接');
  }

  async function restore() {
    if (token && Date.now() < expires - 30000) return true;
    if (!credentials) return false;
    const refreshToken = (await credentials.loadToken())?.token;
    if (!refreshToken) return false;
    const reply = await oauth('token',{grant_type:'refresh_token',refresh_token:refreshToken,scope});
    if (reply.status !== 200) {
      if (reply.data?.error === 'invalid_grant') {
        await credentials.saveToken({token:''});
        return false;
      }
      throw Error('暂时无法恢复 OneDrive 登录');
    }
    token=reply.data.access_token;
    expires=Date.now()+reply.data.expires_in*1000;
    root=null;
    if (reply.data.refresh_token) await credentials.saveToken({token:reply.data.refresh_token});
    return Boolean(token);
  }

  async function graph(path, method = 'GET', data) {
    if (!token || Date.now() >= expires) throw Error('请重新连接 OneDrive');
    const url = new URL(path,graphOrigin);
    if (url.origin !== graphOrigin || !url.pathname.startsWith('/v1.0/me/drive/')) throw Error('无效的 OneDrive 地址');
    const reply = await request({
      url:url.href,method,data,
      headers:{Authorization:'Bearer ' + token,...(data === undefined ? {} : {'Content-Type':'application/json'})}
    });
    if (reply.status < 200 || reply.status >= 300) {
      const error = Error(reply.data?.error?.message || 'OneDrive 请求失败（' + reply.status + '）');
      error.status = reply.status;
      throw error;
    }
    return reply.data;
  }

  async function appRoot() {
    if (!root) root = (await graph('/v1.0/me/drive/special/approot')).id;
    return '/v1.0/me/drive/items/' + encodeURIComponent(root);
  }

  async function listRevisions() {
    let page = await appRoot() + '/children?$select=id,name';
    const items = [];
    while (page) {
      const response = await graph(page);
      items.push(...response.value.filter(item => /^folio-v1-[a-f0-9-]{36}\.json$/i.test(item.name)));
      page = response['@odata.nextLink'];
    }
    return items;
  }

  async function uploadRevision(revision) {
    if (!/^[a-f0-9-]{36}$/i.test(revision.revision)) throw Error('无效的文稿版本');
    const data = JSON.stringify(revision);
    if (new TextEncoder().encode(data).length > 96 * 1024 * 1024) throw Error('文稿过大，当前同步版本支持的上限为 96 MB');
    const path = await appRoot() + ':/folio-v1-' + revision.revision + '.json:/content';
    return graph(path,'PUT',data);
  }

  function parseRevision(reply, item) {
    if (reply.status !== 200) throw Error('下载服务返回 HTTP ' + reply.status);
    let revision;
    try {
      revision = typeof reply.data === 'string'
        ? JSON.parse(reply.data.replace(/^\uFEFF/, ''))
        : reply.data;
    } catch {
      throw Error('下载服务返回了网页或错误文本');
    }
    if (!revision || 'folio-v1-' + revision.revision + '.json' !== item.name) {
      throw Error('下载的文稿版本与云端清单不符');
    }
    return revision;
  }

  async function downloadRevision(item) {
    const itemPath = '/v1.0/me/drive/items/' + encodeURIComponent(item.id);
    let failure;
    // Try a fresh signed URL on each retry. Never forward the Graph token to it.
    for (let attempt = 0; attempt < 2; attempt++) {
      const metadata = await graph(itemPath);
      try {
        const url = new URL(metadata['@microsoft.graph.downloadUrl']);
        if (url.protocol !== 'https:') throw Error('OneDrive 下载地址无效');
        return parseRevision(await request({url:url.href,method:'GET',headers:{},responseType:'text'}),item);
      } catch (error) {
        failure = error;
        if (!attempt) await wait(700);
      }
    }
    const problem = /^下载|^OneDrive/.test(failure?.message || '') ? '（' + failure.message + '）' : '';
    throw Error('OneDrive 文稿下载中断' + problem + '。请换一个网络或暂停 iPad 的 VPN，再点立即同步。');
  }

  async function readFolders() {
    try {
      const item=await graph(await appRoot()+':/folio-folders-v1.json');
      const url=new URL(item['@microsoft.graph.downloadUrl']);
      if(url.protocol!=='https:') throw Error('文件夹清单地址无效');
      const reply=await request({url:url.href,method:'GET',headers:{},responseType:'text'});
      if(reply.status!==200)throw Error('无法下载文件夹清单');
      return typeof reply.data==='string'?JSON.parse(reply.data):reply.data;
    } catch(error) {
      if(error.status===404)return null;
      throw error;
    }
  }

  async function uploadFolders({subjects,dividers}) {
    return graph(await appRoot()+':/folio-folders-v1.json:/content','PUT',JSON.stringify({subjects,dividers}));
  }

  return {connect,restore,listRevisions,uploadRevision,downloadRevision,readFolders,uploadFolders};
}
