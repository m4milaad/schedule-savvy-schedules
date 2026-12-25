import React, { useState, useEffect } from 'react';
import { AdminPanel, TableSkeleton } from "./AdminPanel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { ExternalLink, RefreshCw, Download, Trash2, Search, History } from 'lucide-react';
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { format } from 'date-fns';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import logger from '@/lib/logger';
import { downloadBlob } from '@/lib/download';
import type { Json, Tables } from '@/integrations/supabase/types';


type AuditLogRow = Tables<'audit_logs'>;
type JsonObject = { [key: string]: Json | undefined };

interface AuditLog extends AuditLogRow {
  profiles: {
    full_name: string;
    email: string | null;
  } | null;
}

// Audit triggers store whole rows, so old_data/new_data are JSON objects when present
const asJsonObject = (data: Json | null): JsonObject | null =>
  data && typeof data === 'object' && !Array.isArray(data) ? data : null;

export const AuditLogsTab = () => {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [hasMore, setHasMore] = useState(true);
  const { toast } = useToast();

  const PAGE_SIZE = 100;

  useEffect(() => {
    loadLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadLogs = async () => {
    try {
      setLoading(true);

      // Get total count first
      const { count, error: countError } = await supabase
        .from('audit_logs')
        .select('*', { count: 'exact', head: true });

      if (!countError && count !== null) {
        setTotalCount(count);
      }

      // Fetch audit logs (first page)
      const { data: logsData, error: logsError } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .range(0, PAGE_SIZE - 1);

      if (logsError) throw logsError;

      if (!logsData || logsData.length === 0) {
        setLogs([]);
        setTotalCount(0);
        setHasMore(false);
        return;
      }

      setHasMore(logsData.length >= PAGE_SIZE);

      const logsWithProfiles = await attachProfiles(logsData);
      setLogs(logsWithProfiles);
    } catch (error: unknown) {
      logger.error('Error loading audit logs:', error);
      toast({
        title: "Error",
        description: "Failed to load audit logs",
        variant: "destructive",
      });
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  const loadMore = async () => {
    try {
      setLoadingMore(true);
      const from = logs.length;
      const to = from + PAGE_SIZE - 1;

      const { data: logsData, error } = await supabase
        .from('audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) throw error;

      if (!logsData || logsData.length === 0) {
        setHasMore(false);
        return;
      }

      setHasMore(logsData.length >= PAGE_SIZE);
      const logsWithProfiles = await attachProfiles(logsData);
      setLogs(prev => [...prev, ...logsWithProfiles]);
    } catch (error: unknown) {
      logger.error('Error loading more logs:', error);
      toast({
        title: "Error",
        description: "Failed to load more logs",
        variant: "destructive",
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const attachProfiles = async (logsData: AuditLogRow[]): Promise<AuditLog[]> => {
    const userIds = [...new Set(logsData.map(log => log.user_id || "" || ''))];

    const { data: profilesData } = await supabase
      .from('profiles')
      .select('user_id, full_name, email')
      .in('user_id', userIds);

    return logsData.map(log => ({
      ...log,
      profiles: profilesData?.find(p => p.user_id === log.user_id || "" || '') || null
    }));
  };

  const getActionBadge = (action: string) => {
    // Only deletions get colour; inserts and updates are routine.
    const label = { INSERT: 'Created', UPDATE: 'Updated', DELETE: 'Deleted' }[action] ?? action;
    return (
      <Badge variant="outline" className={cn("font-normal", action === 'DELETE' && "border-destructive/40 text-destructive")}>
        {label}
      </Badge>
    );
  };

  const getUserTypeBadge = (userType: string) => {
    const label = { admin: 'Super admin', department_admin: 'Department admin' }[userType] ?? userType;
    return <span className="text-xs capitalize text-muted-foreground">{label}</span>;
  };

  const exportToCSV = async () => {
    if (totalCount === 0) {
      toast({
        title: "No Data",
        description: "No logs available to export",
        variant: "destructive",
      });
      return;
    }

    try {
      setExporting(true);
      toast({ title: "Exporting...", description: `Fetching all ${totalCount} log entries...` });

      // Fetch ALL logs in batches of 1000
      let allLogs: AuditLogRow[] = [];
      let from = 0;
      const batchSize = 1000;

      while (true) {
        const { data, error } = await supabase
          .from('audit_logs')
          .select('*')
          .order('created_at', { ascending: true })
          .range(from, from + batchSize - 1);

        if (error) throw error;
        if (!data || data.length === 0) break;

        allLogs = [...allLogs, ...data];
        if (data.length < batchSize) break;
        from += batchSize;
      }

      // Fetch all related profiles
      const userIds = [...new Set(allLogs.map(log => log.user_id || "" || ''))];
      const profileMap = new Map<string, { full_name: string; email: string }>();

      // Fetch profiles in batches (in() has limits)
      for (let i = 0; i < userIds.length; i += 50) {
        const batch = userIds.slice(i, i + 50);
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('user_id, full_name, email')
          .in('user_id', batch);

        profilesData?.forEach(p => p.user_id && profileMap.set(p.user_id, { full_name: p.full_name, email: p.email || '' }));
      }

      const headers = ['Timestamp', 'User Name', 'User Email', 'User Type', 'Action', 'Table', 'Description'];
      const csvData = allLogs.map(log => {
        const profile = profileMap.get(log.user_id || "" || '');
        return [
          format(new Date(log.created_at), 'yyyy-MM-dd HH:mm:ss'),
          profile?.full_name || 'Unknown',
          profile?.email || log.user_id || "" || '',
          log.user_type,
          log.action,
          log.table_name,
          log.description || ''
        ];
      });

      const csvContent = [
        headers.join(','),
        ...csvData.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      ].join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      await downloadBlob(blob, `audit_logs_full_${format(new Date(), 'yyyy-MM-dd_HH-mm')}.csv`);

      toast({
        title: "Export Complete",
        description: `Exported all ${allLogs.length} log entries to CSV`,
      });
    } catch (error: unknown) {
      logger.error('Export error:', error);
      toast({
        title: "Export Failed",
        description: (error as Error).message || "Failed to export logs",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  const clearAllLogs = async () => {
    setClearing(true);
    try {
      const { error } = await supabase
        .from('audit_logs')
        .delete()
        .gte('created_at', '1970-01-01'); // Delete all records

      if (error) throw error;

      setLogs([]);
      setTotalCount(0);
      toast({
        title: "Logs Cleared",
        description: "All audit logs have been deleted",
      });
    } catch (error: unknown) {
      logger.error('Error clearing logs:', error);
      toast({
        title: "Error",
        description: (error as Error).message || "Failed to clear logs",
        variant: "destructive",
      });
    } finally {
      setClearing(false);
    }
  };

  const formatFieldName = (field: string): string => {
    return field
      .replace(/_/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\bid\b/gi, 'ID')
      .split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  const formatValue = (value: Json | undefined): string => {
    if (value === null || value === undefined) return 'empty';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (typeof value === 'object') return JSON.stringify(value);
    const str = String(value);
    return str.length > 50 ? str.substring(0, 47) + '...' : str;
  };

  const getChangedFields = (oldData: JsonObject | null, newData: JsonObject | null): string[] => {
    const changes: string[] = [];
    const ignoredFields = ['updated_at', 'created_at', 'id', 'user_id', 'student_id', 'course_id', 'dept_id', 'venue_id', 'teacher_id', 'session_id', 'school_id'];

    if (!oldData && newData) {
      // INSERT - show key fields that were set
      const keyFields = ['full_name', 'email', 'student_name', 'course_name', 'course_code', 'venue_name', 'teacher_name', 'dept_name', 'school_name', 'session_name', 'holiday_name', 'student_enrollment_no', 'semester', 'is_active'];
      for (const field of keyFields) {
        if (newData[field] !== undefined && newData[field] !== null && newData[field] !== '') {
          changes.push(`${formatFieldName(field)}: ${formatValue(newData[field])}`);
        }
      }
      return changes.slice(0, 3); // Limit to 3 fields for readability
    }

    if (oldData && !newData) {
      // DELETE - show what was deleted
      const keyFields = ['full_name', 'student_name', 'course_name', 'course_code', 'venue_name', 'teacher_name', 'student_enrollment_no'];
      for (const field of keyFields) {
        if (oldData[field]) {
          changes.push(`${formatFieldName(field)}: ${formatValue(oldData[field])}`);
          break; // Just show the main identifier
        }
      }
      return changes;
    }

    if (oldData && newData) {
      // UPDATE - show what changed
      for (const key of Object.keys(newData)) {
        if (ignoredFields.includes(key)) continue;
        const oldVal = oldData[key];
        const newVal = newData[key];
        if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
          changes.push(`${formatFieldName(key)}: "${formatValue(oldVal)}" → "${formatValue(newVal)}"`);
        }
      }
    }

    return changes.slice(0, 4); // Limit to 4 changes for readability
  };

  const getDetailedDescription = (log: AuditLog): React.ReactNode => {
    const tableFriendlyNames: { [key: string]: string } = {
      'profiles': 'Profile',
      'students': 'Student',
      'student_enrollments': 'Course Enrollment',
      'courses': 'Course',
      'teachers': 'Teacher',
      'venues': 'Venue',
      'datesheets': 'Exam Schedule',
      'seat_assignments': 'Seat Assignment',
      'departments': 'Department',
      'schools': 'School',
      'sessions': 'Session',
      'holidays': 'Holiday',
    };

    const friendlyTable = tableFriendlyNames[log.table_name] || log.table_name;
    const changes = getChangedFields(asJsonObject(log.old_data), asJsonObject(log.new_data));

    if (changes.length > 0) {
      return (
        <div className="space-y-1.5">
          <div className="font-medium text-xs">
            {log.action === 'INSERT' && `Created ${friendlyTable}`}
            {log.action === 'UPDATE' && `Updated ${friendlyTable}`}
            {log.action === 'DELETE' && `Deleted ${friendlyTable}`}
          </div>
          <ul className="text-[10px] text-muted-foreground space-y-0.5">
            {changes.map((change, i) => (
              <li key={i} className="flex items-start gap-1">
                <span className="w-1 h-1 rounded-full bg-border mt-1.5 flex-shrink-0" />
                {change}
              </li>
            ))}
          </ul>
        </div>
      );
    }

    // Fallback to basic description
    return (
      <span className="text-xs font-medium">
        {log.description || `${friendlyTable} ${log.action.toLowerCase()}`}
      </span>
    );
  };

  const filteredLogs = logs.filter(log => {
    if (!searchTerm) return true;
    const lowerTerm = searchTerm.toLowerCase();
    return (
      log.description?.toLowerCase().includes(lowerTerm) ||
      log.table_name?.toLowerCase().includes(lowerTerm) ||
      log.profiles?.full_name?.toLowerCase().includes(lowerTerm) ||
      log.profiles?.email?.toLowerCase().includes(lowerTerm)
    );
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-4 max-w-[1600px] mx-auto"
    >
      <AdminPanel>
        <div className="admin-toolbar">
          <div className="contents">
            <div className="relative max-w-md w-full">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search logs…"
                className="w-full pl-10"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <span className="text-sm tabular-nums text-muted-foreground">{filteredLogs.length} of {totalCount}</span>
            <div className="flex flex-wrap gap-2">
              <Button onClick={loadLogs} variant="outline" size="sm">
                <RefreshCw className={cn("w-4 h-4 mr-2", loading && "animate-spin")} />
                Refresh
              </Button>
              {import.meta.env.DEV && import.meta.env.VITE_ACADEX_BACKEND === "v1" && (
                <Button asChild variant="outline" size="sm">
                  <a href="http://127.0.0.1:3000/d/acadex-health" target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-4 h-4 mr-2" />Open Grafana
                  </a>
                </Button>
              )}
              <Button
                onClick={exportToCSV}
                variant="outline"
                size="sm"
                disabled={totalCount === 0 || exporting}
              >
                <Download className={cn("w-4 h-4 mr-2", exporting && "animate-spin")} />
                {exporting ? 'Exporting...' : `Export All (${totalCount})`}
              </Button>
              {import.meta.env.VITE_ACADEX_BACKEND !== "v1" && <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={logs.length === 0 || clearing}
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Clear
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Clear History?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete all {totalCount} audit log entries. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={clearAllLogs} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      Delete All
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
            </div>
          </div>
        </div>

        <div>
          {loading ? (
            <TableSkeleton cols={5} />
          ) : filteredLogs.length === 0 ? (
            <div className="text-center py-20 px-4">
              <div className="bg-muted/30 rounded-full w-16 h-16 flex items-center justify-center mx-auto mb-4">
                <History className="w-8 h-8 text-muted-foreground/50" />
              </div>
              <p className="font-medium text-foreground">No audit logs found</p>
              <p className="text-xs text-muted-foreground mt-1">
                {searchTerm ? "Try adjusting your search query." : "Activity will appear here when changes are made."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent border-b border-border/60">
                    <TableHead className="w-[160px] text-xs font-medium pl-6">Timestamp</TableHead>
                    <TableHead className="w-[200px] text-xs font-medium">User</TableHead>
                    <TableHead className="w-[120px] text-xs font-medium">Action</TableHead>
                    <TableHead className="w-[140px] text-xs font-medium">Entity</TableHead>
                    <TableHead className="min-w-[300px] text-xs font-medium">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log) => (
                    <TableRow key={log.id} className="group">
                      <TableCell className="pl-6 py-3 text-sm tabular-nums">
                        {format(new Date(log.created_at), 'd MMM yyyy')}
                        <div className="text-xs text-muted-foreground">
                          {format(new Date(log.created_at), 'HH:mm')}
                        </div>
                      </TableCell>
                      <TableCell className="py-3">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium leading-none text-foreground/90">
                            {log.profiles?.full_name || 'Unknown User'}
                          </span>
                          <span className="text-xs text-muted-foreground mt-1 truncate max-w-[180px]">
                            {log.profiles?.email || log.user_id || "" || ''}
                          </span>
                          {getUserTypeBadge(log.user_type)}
                        </div>
                      </TableCell>
                      <TableCell className="py-3">
                        {getActionBadge(log.action)}
                      </TableCell>
                      <TableCell className="py-3">
                        <span className="text-sm text-muted-foreground">{log.table_name}</span>
                      </TableCell>
                      <TableCell className="py-3 pr-6">
                        {getDetailedDescription(log)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Load More Button */}
          {!loading && hasMore && filteredLogs.length > 0 && !searchTerm && (
            <div className="flex justify-center py-6 border-t border-border/40">
              <Button
                onClick={loadMore}
                variant="outline"
                disabled={loadingMore}
                className="min-w-[200px]"
              >
                <RefreshCw className={cn("w-4 h-4 mr-2", loadingMore && "animate-spin")} />
                {loadingMore ? 'Loading...' : `Load More (${logs.length} of ${totalCount})`}
              </Button>
            </div>
          )}
        </div>
      </AdminPanel>

      <div className="text-xs text-center text-muted-foreground py-2">
        Showing {filteredLogs.length} of {totalCount} total records
        {logs.length < totalCount && !searchTerm && hasMore && (
          <span> · Click "Load More" to see older logs</span>
        )}
      </div>
    </motion.div>
  );
};
