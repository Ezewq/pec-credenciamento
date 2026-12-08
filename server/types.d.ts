declare module 'qrcode' {
  export interface QRCodeToBufferOptions {
    width?: number;
    margin?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
  }
  export interface QRCodeBitMatrix {
    size: number;
    get(row: number, col: number): number;
  }
  export interface QRCodeResult {
    modules: QRCodeBitMatrix;
  }
  export function toBuffer(text: string, options?: QRCodeToBufferOptions): Promise<Buffer>;
  export function create(text: string, options?: QRCodeToBufferOptions): QRCodeResult;
}
