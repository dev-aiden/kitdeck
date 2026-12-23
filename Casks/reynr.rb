cask "reynr" do
  arch arm: "aarch64", intel: "x64"

  version "0.9.6"
  sha256 arm:   "6eb5488720e0098b80347cc59ae43ba2a75f3cbff2f3407efb6edeada771b3f0",
         intel: "c5fa0bdaf306c3f3059b7c2eb76d05791a95750bf3a0abb0ee4932381afd0bec"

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
