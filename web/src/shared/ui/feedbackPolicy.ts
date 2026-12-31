import { ApiError } from '../http/client.ts';

export function failurePolicy(error: unknown) {
  const status = error instanceof ApiError ? error.status : undefined;
  switch (status) {
    case 401: return { title: '登录已过期，请重新登录', retry: false };
    case 403: return { title: '没有执行此操作的权限', retry: false };
    case 404: return { title: '内容不存在或不可见', retry: false };
    case 409: return { title: '内容已变化，请重新加载后核对', retry: true };
    default: return { title: '暂时无法完成操作', retry: true };
  }
}
