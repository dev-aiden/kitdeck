cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.10.1"
  sha256 arm:   "4b71596bd87de725c49dc71b08ce8701fef6df472a4d5482ae8638d0cffc014c",
         intel: "c2bfb5f88829041fecb68659ffcf1fffcde3911a85b9299ea33058ad91037762"

  url "https://github.com/reynrhq/reynr/releases/download/v#{version}/Reynr_#{version}_#{arch}.dmg"
  name "Reynr"
  desc "Lightweight local workspace for running AI coding CLIs side by side without an IDE"
  homepage "https://github.com/reynrhq/reynr"

  livecheck do
    url :url
    strategy :github_latest
  end

  app "Reynr.app"

  zap trash: [
    "~/.reynr",
    "~/Library/Application Support/dev.aiden.reynr",
    "~/Library/Caches/dev.aiden.reynr",
    "~/Library/Preferences/dev.aiden.reynr.plist",
  ]
end
