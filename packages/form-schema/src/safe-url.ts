const isSafeWebUrl = (value: string, allowHttp: boolean): boolean => {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || (allowHttp && url.protocol === "http:")) &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
};

export const isSafeHttpUrl = (value: string): boolean =>
  isSafeWebUrl(value, true);

export const isSafeHttpsUrl = (value: string): boolean =>
  isSafeWebUrl(value, false);
