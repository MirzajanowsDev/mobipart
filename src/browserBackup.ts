import type {Store} from './domain';

type Directory = FileSystemDirectoryHandle & {
 queryPermission:(options:{mode:'readwrite'})=>Promise<PermissionState>;
 requestPermission:(options:{mode:'readwrite'})=>Promise<PermissionState>;
};
export type BackupFolder={handle:Directory;selection:string;at?:string;version?:string|null;day?:string};
export const browserBackupSupported=()=>false;
export async function readBackupFolder(_org:string):Promise<BackupFolder|undefined>{return undefined;}
export async function chooseBackupFolder(_org:string):Promise<boolean>{return false;}
export async function backupPermission(_folder:BackupFolder,_request=false):Promise<PermissionState>{return 'denied';}
export async function writeBrowserBackup(_org:string,_payload:Store,_version:string|null,_force=false){}
