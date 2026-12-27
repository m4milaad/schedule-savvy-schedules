import { Link } from "react-router-dom";
import { AppResetDialog } from "@/components/AppResetDialog";
import { PlainPage } from "@/components/PlainPage";
import { Button } from "@/components/ui/button";

const NotFound = () => (
  <PlainPage title="This page does not exist">
    <p className="text-muted-foreground">The link may be old or typed wrong. If you see this page again and again, clear the app data on this device.</p>
    <div className="flex flex-wrap gap-2">
      <Button asChild><Link to="/">Go to Acadex</Link></Button>
      <AppResetDialog trigger={<Button variant="outline">Clear app data</Button>} />
    </div>
  </PlainPage>
);

export default NotFound;
