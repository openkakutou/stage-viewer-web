/** A gathered file plus its path relative to the folder the user picked (as `<wuik-file-drop-zone directory>` reports it). */
export interface GatheredFile {
  file: File;
  relativePath: string;
}
