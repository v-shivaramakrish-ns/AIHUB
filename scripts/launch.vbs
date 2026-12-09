' Runs scripts\launch.js with no window. Arguments: the full path of node.exe, then the stratos:// link (optional).
' The link is passed on, so launch.js can tell a plain start from a restart (stratos://restart?origin=...).
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
q = Chr(34)
node = "node"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
cmd = q & node & q & " " & q & folder & "\launch.js" & q
If WScript.Arguments.Count > 1 Then cmd = cmd & " " & q & WScript.Arguments(1) & q
shell.Run cmd, 0, False
