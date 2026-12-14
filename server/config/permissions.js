const permissions = Object.freeze({
  admin: Object.freeze({
    createProject: true,
    manageMembers: true,
    assignIssues: true,
    changeIssueStatus: true,
    deleteIssue: true,
    viewReports: true,
    changeRoles: true,
  }),
  manager: Object.freeze({
    createProject: true,
    manageMembers: true,
    assignIssues: true,
    changeIssueStatus: true,
    deleteIssue: true,
    viewReports: true,
    changeRoles: false,
  }),
  developer: Object.freeze({
    createProject: true,
    manageMembers: true,
    assignIssues: false,
    changeIssueStatus: true,
    deleteIssue: false,
    viewReports: false,
    changeRoles: false,
  }),
  reporter: Object.freeze({
    createProject: true,
    manageMembers: true,
    assignIssues: false,
    changeIssueStatus: false,
    deleteIssue: false,
    viewReports: false,
    changeRoles: false,
  }),
});

const getPermissions = (role) => permissions[role] || permissions.reporter;

module.exports = { permissions, getPermissions };
