# CIVIC Network

Use Python 3.10+ on computers you control on the same trusted private LAN. Extract the ZIP and open a terminal in the extracted folder. Substitute python3 for python where required.

On the gateway computer, issue one key per computer. Share each key privately with its owner. Substitute your gateway's LAN IPv4 address for 192.168.1.20 on both sides.

    python gateway.py --issue laptop1
    python gateway.py --issue laptop2
    python gateway.py --bind 192.168.1.20

Open http://127.0.0.1:9210 on the gateway. Allow inbound TCP 9211 only from participating private LAN machines if necessary. For one-computer testing use 127.0.0.1 throughout.

On laptop1, run the following and paste its key when prompted. Disk measures percentage used on the home volume.

    python node.py 192.168.1.20 laptop1 disk

On laptop2 install psutil for cpu, memory or battery, then choose one.

    python -m pip install psutil
    python node.py 192.168.1.20 laptop2 cpu

Leave processes open. Ctrl+C stops them. A node retries automatically while running. Use synchronized clocks within 60 seconds. To remove a node and invalidate its key, run python gateway.py --revoke laptop1 on the gateway.

The local dashboard is separate from the city simulation. Reports contain the chosen name, timestamp, metric and percentage. The gateway stores keys and latest readings in .civic-network.sqlite3 under your home folder. Protect that file. Reports are HMAC signed but travel in plaintext. Use only a trusted private network. No internet exposure, remote control, discovery broadcast, background installation or offline replay. The gateway address and node key are supplied manually.

Run python test_network.py with psutil installed and ports 9210 and 9211 free to test locally.
