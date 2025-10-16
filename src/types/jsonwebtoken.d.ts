declare module 'jsonwebtoken' {
  export type Secret = string | Buffer;

  export interface SignOptions {
    expiresIn?: string | number;
  }

  export interface VerifyOptions {}

  export interface JwtPayload {
    [key: string]: unknown;
  }

  export function sign(
    payload: string | Buffer | object,
    secretOrPrivateKey: Secret,
    options?: SignOptions,
  ): string;

  export function verify(
    token: string,
    secretOrPublicKey: Secret,
    options?: VerifyOptions,
  ): JwtPayload | string;

  const jsonwebtoken: {
    sign: typeof sign;
    verify: typeof verify;
  };

  export default jsonwebtoken;
}
