export interface TreeNode {
  name: string;
  path: string;
  isLeaf: boolean;
  pageName?: string;
  /** Physical or synthetic path of the page represented by this node. */
  pagePath?: string;
  /** Stable key used to merge a namespace folder with a page of the same name. */
  namespaceKey?: string;
  canonicalPage?: boolean;
  virtual?: boolean;
  modifiedAt?: number;
  sortTime?: number;
  children?: TreeNode[];
}
