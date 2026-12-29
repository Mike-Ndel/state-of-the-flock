import { migrationApi } from '../lib/api-client';

describe('migration workbook upload client', () => {
  const originalXhr = global.XMLHttpRequest;

  afterEach(() => { global.XMLHttpRequest = originalXhr; });

  it('sends multipart with the bearer token and reports byte progress without setting a multipart content type', async () => {
    let request: any;
    class MockXhr {
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 201;
      statusText = 'Created';
      responseText = '{"batchId":"batch-1","report":{}}';
      withCredentials = false;
      headers = new Map<string, string>();
      constructor() { request = this; }
      open = jest.fn();
      setRequestHeader = jest.fn((name: string, value: string) => this.headers.set(name, value));
      send = jest.fn(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent);
        this.onload?.();
      });
      abort = jest.fn(() => this.onabort?.());
    }
    global.XMLHttpRequest = MockXhr as unknown as typeof XMLHttpRequest;
    const progress = jest.fn();

    await expect(migrationApi.uploadWorkbook(
      'access-token',
      new File(['synthetic'], 'records.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      undefined,
      progress,
    )).resolves.toEqual({ batchId: 'batch-1', report: {} });

    expect(request.withCredentials).toBe(true);
    expect(request.headers.get('Authorization')).toBe('Bearer access-token');
    expect(request.headers.has('Content-Type')).toBe(false);
    expect(request.send.mock.calls[0][0]).toBeInstanceOf(FormData);
    expect(progress).toHaveBeenCalledWith(50);
  });

  it('aborts the in-flight multipart request when the caller cancels', async () => {
    let request: any;
    class MockXhr {
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 0;
      statusText = '';
      responseText = '';
      withCredentials = false;
      constructor() { request = this; }
      open = jest.fn();
      setRequestHeader = jest.fn();
      send = jest.fn();
      abort = jest.fn(() => this.onabort?.());
    }
    global.XMLHttpRequest = MockXhr as unknown as typeof XMLHttpRequest;
    const controller = new AbortController();
    const pending = migrationApi.uploadWorkbook('access-token', new File(['synthetic'], 'records.xlsx'), controller.signal);

    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(request.abort).toHaveBeenCalledTimes(1);
  });
});
