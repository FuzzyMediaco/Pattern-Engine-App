import type { DriveFileNode, DriveWorkspaceSummary } from '../types/pattern.ts';

interface DriveRawFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  modifiedTime?: string;
  webViewLink?: string;
  size?: string;
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

async function driveFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${errText.slice(0, 280)}`);
  }

  return (await res.json()) as T;
}

async function listFolderChildren(folderId: string, accessToken: string, pageSize = 100): Promise<DriveRawFile[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent('files(id,name,mimeType,parents,modifiedTime,webViewLink,size)');
  const url = `${DRIVE_API}/files?q=${q}&fields=${fields}&pageSize=${pageSize}&orderBy=folder,name`;
  const data = await driveFetch<{ files?: DriveRawFile[] }>(url, accessToken);
  return data.files || [];
}

async function findFolderByName(
  name: string,
  accessToken: string,
  parentId?: string
): Promise<DriveRawFile | null> {
  const safeName = name.replace(/'/g, "\\'");
  const parentFilter = parentId ? ` and '${parentId}' in parents` : '';
  const q = encodeURIComponent(
    `name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentFilter}`
  );
  const fields = encodeURIComponent('files(id,name,mimeType,parents,modifiedTime,webViewLink)');
  const url = `${DRIVE_API}/files?q=${q}&fields=${fields}&pageSize=5`;
  const data = await driveFetch<{ files?: DriveRawFile[] }>(url, accessToken);
  return data.files?.[0] || null;
}

async function createFolder(name: string, accessToken: string, parentId?: string): Promise<DriveRawFile> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) metadata.parents = [parentId];

  return driveFetch<DriveRawFile>(`${DRIVE_API}/files`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
}

export async function readDriveFileTextPreview(
  fileId: string,
  mimeType: string,
  accessToken: string
): Promise<string> {
  try {
    if (mimeType === 'application/vnd.google-apps.document') {
      const res = await fetch(`${DRIVE_API}/files/${fileId}/export?mimeType=text/plain`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) return (await res.text()).slice(0, 6000);
    }

    if (
      mimeType.startsWith('text/') ||
      mimeType === 'application/json' ||
      mimeType === 'image/svg+xml' ||
      mimeType === 'application/xml'
    ) {
      const res = await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (res.ok) return (await res.text()).slice(0, 6000);
    }

    // For PDFs or binary pattern files, fetch full metadata so the AI knows dimensions/name/category
    const meta = await driveFetch<DriveRawFile & { description?: string }>(
      `${DRIVE_API}/files/${fileId}?fields=id,name,mimeType,description,size,modifiedTime`,
      accessToken
    );
    return `Reference Pattern File: ${meta.name} (${meta.mimeType}, size: ${meta.size || 'unknown'} bytes). ${
      meta.description ? `Notes: ${meta.description}` : ''
    }`;
  } catch (err) {
    return `Unable to read file preview: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }
}

export async function discoverPatternEngineWorkspace(accessToken: string): Promise<DriveWorkspaceSummary> {
  let root = await findFolderByName('Pattern Engine', accessToken);
  if (!root) {
    return {
      connected: true,
      folders: {},
      dataFiles: [],
      buildFiles: [],
      testFiles: [],
      toolFiles: [],
      researchContextSummary:
        'No "Pattern Engine" folder was found yet in Google Drive. You can still generate patterns or create the folder on save.',
    };
  }

  const topChildren = await listFolderChildren(root.id, accessToken);
  const folders: Record<string, string> = { root: root.id };

  for (const child of topChildren) {
    if (child.mimeType === 'application/vnd.google-apps.folder') {
      if (['Data', 'Build', 'Tools', 'Tests'].includes(child.name)) {
        folders[child.name] = child.id;
      }
    }
  }

  const dataFiles: DriveFileNode[] = [];
  const buildFiles: DriveFileNode[] = [];
  const testFiles: DriveFileNode[] = [];
  const toolFiles: DriveFileNode[] = [];

  // Traverse Data -> Category -> Subcategory -> Files (up to 3 levels)
  if (folders.Data) {
    const level1 = await listFolderChildren(folders.Data, accessToken);
    for (const item of level1) {
      if (item.mimeType === 'application/vnd.google-apps.folder') {
        const categoryName = item.name;
        const level2 = await listFolderChildren(item.id, accessToken);
        for (const sub of level2) {
          if (sub.mimeType === 'application/vnd.google-apps.folder') {
            const subName = sub.name;
            const level3 = await listFolderChildren(sub.id, accessToken);
            for (const f of level3) {
              if (f.mimeType !== 'application/vnd.google-apps.folder') {
                dataFiles.push({
                  id: f.id,
                  name: f.name,
                  mimeType: f.mimeType,
                  folderRole: 'Data',
                  category: categoryName,
                  subCategory: subName,
                  modifiedTime: f.modifiedTime,
                  webViewLink: f.webViewLink,
                  size: f.size,
                });
              }
            }
          } else {
            dataFiles.push({
              id: sub.id,
              name: sub.name,
              mimeType: sub.mimeType,
              folderRole: 'Data',
              category: categoryName,
              modifiedTime: sub.modifiedTime,
              webViewLink: sub.webViewLink,
              size: sub.size,
            });
          }
        }
      } else {
        dataFiles.push({
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          folderRole: 'Data',
          category: 'General',
          modifiedTime: item.modifiedTime,
          webViewLink: item.webViewLink,
          size: item.size,
        });
      }
    }
  }

  // Also grab any top-level research docs inside Pattern Engine root
  for (const child of topChildren) {
    if (child.mimeType !== 'application/vnd.google-apps.folder') {
      dataFiles.push({
        id: child.id,
        name: child.name,
        mimeType: child.mimeType,
        folderRole: 'root',
        category: 'Root Research',
        modifiedTime: child.modifiedTime,
        webViewLink: child.webViewLink,
        size: child.size,
      });
    }
  }

  if (folders.Build) {
    const children = await listFolderChildren(folders.Build, accessToken);
    for (const f of children) {
      if (f.mimeType !== 'application/vnd.google-apps.folder') {
        buildFiles.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          folderRole: 'Build',
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
          size: f.size,
        });
      }
    }
  }

  if (folders.Tests) {
    const children = await listFolderChildren(folders.Tests, accessToken);
    for (const f of children) {
      if (f.mimeType !== 'application/vnd.google-apps.folder') {
        testFiles.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          folderRole: 'Tests',
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
          size: f.size,
        });
      }
    }
  }

  if (folders.Tools) {
    const children = await listFolderChildren(folders.Tools, accessToken);
    for (const f of children) {
      if (f.mimeType !== 'application/vnd.google-apps.folder') {
        toolFiles.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          folderRole: 'Tools',
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
          size: f.size,
        });
      }
    }
  }

  // Read up to 4 text/research files from Data or Root to synthesize a concise research grounding summary
  const textCandidates = dataFiles
    .filter(
      (f) =>
        f.mimeType === 'application/vnd.google-apps.document' ||
        f.mimeType.startsWith('text/') ||
        f.mimeType === 'application/json' ||
        f.name.toLowerCase().includes('research') ||
        f.name.toLowerCase().includes('analysis') ||
        f.name.toLowerCase().includes('building')
    )
    .slice(0, 4);

  const researchSnippets: string[] = [];
  for (const candidate of textCandidates) {
    const preview = await readDriveFileTextPreview(candidate.id, candidate.mimeType, accessToken);
    researchSnippets.push(`[${candidate.name}]: ${preview.slice(0, 900)}`);
  }

  const categoryCounts = new Map<string, number>();
  for (const df of dataFiles) {
    const cat = df.category || 'Uncategorized';
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  }
  const catLine = Array.from(categoryCounts.entries())
    .map(([c, count]) => `${c} (${count})`)
    .join(', ');

  const researchContextSummary = [
    `Indexed ${dataFiles.length} reference files across Pattern Engine Drive (${catLine || 'no categorized files'}).`,
    ...researchSnippets,
  ].join('\n\n');

  return {
    connected: true,
    rootFolderId: root.id,
    folders,
    dataFiles,
    buildFiles,
    testFiles,
    toolFiles,
    researchContextSummary,
  };
}

export async function saveFileToPatternEngineFolder(
  accessToken: string,
  targetRole: 'Build' | 'Tests',
  fileName: string,
  mimeType: string,
  content: string
): Promise<{ fileId: string; webViewLink?: string; folderId: string }> {
  let root = await findFolderByName('Pattern Engine', accessToken);
  if (!root) {
    root = await createFolder('Pattern Engine', accessToken);
  }

  let targetFolder = await findFolderByName(targetRole, accessToken, root.id);
  if (!targetFolder) {
    targetFolder = await createFolder(targetRole, accessToken, root.id);
  }

  const boundary = 'pattern_engine_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: fileName,
    parents: [targetFolder.id],
    mimeType,
  });

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}; charset=UTF-8\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--`;

  const uploaded = await driveFetch<DriveRawFile>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  return {
    fileId: uploaded.id,
    webViewLink: uploaded.webViewLink,
    folderId: targetFolder.id,
  };
}
