<p align="center">
  <a href="https://www.appcontrol.com"><img src="img/logo.png" width="512" alt="AppControl logo" /></a>
</p>

<h2 align="center">AppControl Widget for Corsair iCUE</h2>

<p align="center">
  A widget for the Corsair Xeneon Edge that shows live data from the <a href="https://www.appcontrol.com">AppControl</a> Windows app: system graphs, the busiest apps, and security events.
</p>

<p align="center">
  <a href="https://github.com/AppControlLabs/appcontrol-corsair-icue-widget/releases/latest">
    <img alt="Download Latest Release" src="https://img.shields.io/badge/Download-Latest%20Release-blue?style=for-the-badge">
  </a>
</p>

<p align="center">
  <img src="img/xeneon-edge.png" alt="Two AppControl widgets on a Xeneon Edge: network traffic, and CPU with the busiest apps" />
</p>

<p align="center">
  <img src="img/xeneon-edge-2.png" alt="Three AppControl widgets on a Xeneon Edge: a CPU graph, the event list, and the activity log" />
</p>

## Prerequisites

- [AppControl 2.0](https://www.appcontrol.com) Pro+ with **Enable Local AI queries** turned on
- Corsair iCUE 5.52 or later with a Xeneon Edge
- Windows only

## Installation

1. Download `appcontrol.icuewidget` from the [latest release](https://github.com/AppControlLabs/appcontrol-corsair-icue-widget/releases/latest).
2. In iCUE, open the widgets section, click **+** above the list of available widgets and select the file. Approve the access to `localhost` it asks for.
3. In AppControl, open Settings -> AI Assistant Integration and copy the **Address** and **Access code** into the widget's **Connection** settings.

## Settings

| Setting | Options |
|---------|---------|
| Show | Graph, Graph and apps, Apps, Events, Activity log |
| Metric | CPU, Memory, Disk, GPU, Network, Temperature |
| Graph shows the last | 1 to 5 minutes |
| GPU shown | First available, or GPU 1 to 4 |
| Separate download and upload | Network graph only |
| Rank apps by | Same as metric, CPU, Memory, Disk, Network, GPU |
| Events shown | Alerts, App launches, All activity |
| Personalization | Text, accent and background colors, background transparency |

The widget reads from the AppControl service on the same PC and sends nothing anywhere else.

## License

MIT. The bundled Roboto font is under the Apache License 2.0, see `appcontrol/resources/fonts/LICENSE.txt`.

This repository contains the open iCUE widget for AppControl. The AppControl desktop application remains proprietary.

*Corsair, iCUE, and Xeneon are trademarks of Corsair Memory, Inc. AppControl is not affiliated with or endorsed by Corsair.*
